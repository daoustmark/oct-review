const fs = require('fs').promises;
const path = require('path');
const logger = require('./logger');

const STATE_FILE = path.join(__dirname, '../../data/state.json');

/**
 * State management for tracking buyer conversion values
 *
 * State file format:
 * {
 *   "last_run": "2025-10-09T03:00:00Z",
 *   "buyers": {
 *     "buyer@example.com": {
 *       "date_added": "2025-09-15T14:30:00Z",
 *       "last_sent_value": 150,
 *       "inquiry_count": 3,
 *       "has_loi": false,
 *       "last_upload_date": "2025-10-09T03:00:00Z"
 *     }
 *   }
 * }
 */

class StateManager {
  constructor() {
    this.state = null;
  }

  /**
   * Load state from file
   * @returns {Object} State object
   */
  async load() {
    try {
      const data = await fs.readFile(STATE_FILE, 'utf8');
      this.state = JSON.parse(data);
      logger.info('State file loaded', {
        buyers_count: Object.keys(this.state.buyers || {}).length,
        last_run: this.state.last_run,
      });
      return this.state;
    } catch (error) {
      if (error.code === 'ENOENT') {
        // File doesn't exist, create new state
        logger.info('No state file found, creating new state');
        this.state = {
          last_run: null,
          buyers: {},
        };
        return this.state;
      }
      logger.error('Failed to load state file', { error: error.message });
      throw error;
    }
  }

  /**
   * Save state to file
   */
  async save() {
    try {
      // Ensure directory exists
      await fs.mkdir(path.dirname(STATE_FILE), { recursive: true });

      // Update last_run timestamp
      this.state.last_run = new Date().toISOString();

      // Write state file
      await fs.writeFile(
        STATE_FILE,
        JSON.stringify(this.state, null, 2),
        'utf8'
      );

      logger.info('State file saved', {
        buyers_count: Object.keys(this.state.buyers || {}).length,
        last_run: this.state.last_run,
      });
    } catch (error) {
      logger.error('Failed to save state file', { error: error.message });
      throw error;
    }
  }

  /**
   * Get buyer state by email
   * @param {string} email
   * @returns {Object|null}
   */
  getBuyer(email) {
    return this.state.buyers[email] || null;
  }

  /**
   * Update buyer state
   * @param {string} email
   * @param {Object} buyerData
   */
  updateBuyer(email, buyerData) {
    this.state.buyers[email] = {
      ...this.state.buyers[email],
      ...buyerData,
      last_updated: new Date().toISOString(),
    };
  }

  /**
   * Find buyers whose conversion values have changed
   * @param {Array} buyers - Array of enriched buyers with conversion_value
   * @returns {Array} Buyers whose values have changed
   */
  findChangedBuyers(buyers) {
    const changedBuyers = [];

    for (const buyer of buyers) {
      const existingState = this.getBuyer(buyer.email);

      // New buyer or value changed
      if (!existingState || existingState.last_sent_value !== buyer.conversion_value) {
        changedBuyers.push({
          ...buyer,
          previous_value: existingState?.last_sent_value || null,
          is_new: !existingState,
        });
      }
    }

    logger.info(`Found ${changedBuyers.length} buyers with changed values out of ${buyers.length} total`, {
      new_buyers: changedBuyers.filter(b => b.is_new).length,
      updated_buyers: changedBuyers.filter(b => !b.is_new).length,
    });

    return changedBuyers;
  }

  /**
   * Mark buyers as uploaded with their current conversion value
   * @param {Array} buyers - Buyers that were successfully uploaded
   */
  markAsUploaded(buyers) {
    for (const buyer of buyers) {
      this.updateBuyer(buyer.email, {
        date_added: buyer.date_added,
        last_sent_value: buyer.conversion_value,
        inquiry_count: buyer.inquiry_count,
        has_loi: buyer.has_loi,
        loi_date: buyer.loi_date,
        last_upload_date: new Date().toISOString(),
        gclid: buyer.gclid || null,
        wbraid: buyer.wbraid || null,
        gbraid: buyer.gbraid || null,
        ads_txn_id: buyer.ads_txn_id || null,
      });
    }

    logger.info(`Marked ${buyers.length} buyers as uploaded`);
  }

  /**
   * Get summary statistics from current state
   * @returns {Object}
   */
  getStats() {
    const buyers = Object.values(this.state.buyers);

    return {
      total_buyers: buyers.length,
      last_run: this.state.last_run,
      value_distribution: {
        loi: buyers.filter(b => b.last_sent_value === 2000).length,
        high: buyers.filter(b => b.last_sent_value >= 400 && b.last_sent_value < 2000).length,
        medium: buyers.filter(b => b.last_sent_value >= 150 && b.last_sent_value < 400).length,
        low: buyers.filter(b => b.last_sent_value > 0 && b.last_sent_value < 150).length,
        dead: buyers.filter(b => b.last_sent_value === 0.01).length,
      },
    };
  }
}

module.exports = StateManager;

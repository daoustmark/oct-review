const { GoogleAdsApi } = require('google-ads-api');
const crypto = require('crypto');
const logger = require('./logger');

class GoogleAdsClient {
  constructor() {
    this.developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    this.customerId = process.env.GOOGLE_ADS_CUSTOMER_ID;
    this.conversionActionId = process.env.GOOGLE_ADS_CONVERSION_ACTION_ID;
    this.clientId = process.env.GOOGLE_ADS_CLIENT_ID;
    this.clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;
    this.refreshToken = process.env.GOOGLE_ADS_REFRESH_TOKEN;

    if (!this.developerToken || !this.customerId) {
      throw new Error('Google Ads credentials not configured in .env');
    }

    if (!this.clientId || !this.clientSecret || !this.refreshToken) {
      throw new Error('OAuth2 credentials missing. Run: node src/setup-oauth.js');
    }

    this.client = null;
    this.customer = null;
  }

  /**
   * Initialize Google Ads API client with OAuth2 credentials
   */
  async initialize() {
    try {
      logger.info('Initializing Google Ads API client with OAuth2');

      this.client = new GoogleAdsApi({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        developer_token: this.developerToken,
      });

      this.customer = this.client.Customer({
        customer_id: this.customerId,
        refresh_token: this.refreshToken,
      });

      logger.info('Google Ads API client initialized', {
        customer_id: this.customerId,
      });

    } catch (error) {
      logger.error('Failed to initialize Google Ads API client', {
        error: error.message,
        stack: error.stack
      });
      throw error;
    }
  }

  /**
   * Hash email for Google Ads enhanced conversions
   * @param {string} email
   * @returns {string} SHA256 hash
   */
  hashEmail(email) {
    return crypto
      .createHash('sha256')
      .update(email.toLowerCase().trim())
      .digest('hex');
  }

  /**
   * Get summary of available click identifiers for a buyer
   * @param {Object} buyer
   * @returns {string} Summary like "email+gclid+wbraid" or "email_only"
   */
  getIdentifierSummary(buyer) {
    const ids = ['email'];
    if (buyer.gclid) ids.push('gclid');
    if (buyer.wbraid) ids.push('wbraid');
    if (buyer.gbraid) ids.push('gbraid');
    return ids.length > 1 ? ids.join('+') : 'email_only';
  }

  /**
   * List all conversion actions to help find the conversion action ID
   * @returns {Array} Conversion actions
   */
  async listConversionActions() {
    try {
      logger.info('Fetching conversion actions from Google Ads');

      const query = `
        SELECT
          conversion_action.id,
          conversion_action.name,
          conversion_action.type,
          conversion_action.status,
          conversion_action.category
        FROM conversion_action
        WHERE conversion_action.status = 'ENABLED'
      `;

      const results = await this.customer.query(query);

      const conversions = results.map(row => ({
        id: row.conversion_action.id,
        name: row.conversion_action.name,
        type: row.conversion_action.type,
        category: row.conversion_action.category,
        resource_name: row.conversion_action.resource_name,
      }));

      logger.info(`Found ${conversions.length} enabled conversion actions`);
      return conversions;

    } catch (error) {
      logger.error('Failed to list conversion actions', {
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Upload a single enhanced conversion
   * @param {Object} buyer - Buyer with conversion data
   * @returns {Object} Upload result
   */
  async uploadConversion(buyer) {
    try {
      if (!this.conversionActionId) {
        throw new Error('GOOGLE_ADS_CONVERSION_ACTION_ID not set in .env. Run listConversionActions() first.');
      }

      // Build user identifiers - always include email for enhanced conversions
      const userIdentifiers = [
        {
          hashed_email: this.hashEmail(buyer.email),
        },
      ];

      const conversion = {
        conversion_action: `customers/${this.customerId}/conversionActions/${this.conversionActionId}`,
        conversion_date_time: new Date(buyer.date_added).toISOString(),
        conversion_value: buyer.conversion_value,
        currency_code: 'USD',
        user_identifiers: userIdentifiers,
      };

      // Add click identifiers if available (direct fields, not in user_identifiers)
      // Google Ads supports multiple identifiers for maximum matching
      if (buyer.gclid) {
        conversion.gclid = buyer.gclid;
      }
      if (buyer.wbraid) {
        conversion.wbraid = buyer.wbraid;
      }
      if (buyer.gbraid) {
        conversion.gbraid = buyer.gbraid;
      }

      logger.debug('Uploading conversion', {
        email: buyer.email,
        gclid: buyer.gclid || 'none',
        wbraid: buyer.wbraid || 'none',
        gbraid: buyer.gbraid || 'none',
        click_ids: this.getIdentifierSummary(buyer),
        value: buyer.conversion_value,
        date: buyer.date_added,
        customer_id: this.customerId,
        conversion_action_id: this.conversionActionId,
      });

      // Pass customer_id without dashes
      const response = await this.customer.conversionUploads.uploadClickConversions({
        customer_id: this.customerId,
        conversions: [conversion],
        partial_failure: true,
      });

      return {
        success: true,
        buyer: buyer.email,
        value: buyer.conversion_value,
        has_gclid: !!buyer.gclid,
        has_wbraid: !!buyer.wbraid,
        has_gbraid: !!buyer.gbraid,
        response,
      };

    } catch (error) {
      // Properly serialize error object
      const errorMessage = error.message || JSON.stringify(error, null, 2);

      logger.error('Failed to upload conversion', {
        email: buyer.email,
        gclid: buyer.gclid || 'none',
        wbraid: buyer.wbraid || 'none',
        gbraid: buyer.gbraid || 'none',
        error: errorMessage,
        error_full: JSON.stringify(error, Object.getOwnPropertyNames(error), 2),
      });

      return {
        success: false,
        buyer: buyer.email,
        value: buyer.conversion_value,
        has_gclid: !!buyer.gclid,
        has_wbraid: !!buyer.wbraid,
        has_gbraid: !!buyer.gbraid,
        error: errorMessage,
      };
    }
  }

  /**
   * Upload conversion adjustment (restatement) for changed values
   * @param {Object} buyer - Buyer with changed conversion value
   * @returns {Object} Upload result
   */
  async uploadConversionAdjustment(buyer) {
    try {
      if (!this.conversionActionId) {
        throw new Error('GOOGLE_ADS_CONVERSION_ACTION_ID not set in .env.');
      }

      // Build user identifiers - email is required for adjustments
      const userIdentifiers = [
        {
          hashed_email: this.hashEmail(buyer.email),
        },
      ];

      const adjustment = {
        conversion_action: `customers/${this.customerId}/conversionActions/${this.conversionActionId}`,
        adjustment_type: 'RESTATEMENT',
        adjustment_date_time: new Date().toISOString(), // When the adjustment is made
        conversion_date_time: new Date(buyer.date_added).toISOString(), // Original conversion time
        restatement_value: {
          adjusted_value: buyer.conversion_value,
          currency_code: 'USD',
        },
        user_identifiers: userIdentifiers,
      };

      logger.debug('Uploading conversion adjustment', {
        email: buyer.email,
        previous_value: buyer.previous_value,
        new_value: buyer.conversion_value,
        change: buyer.conversion_value > buyer.previous_value ? 'increase' : 'decrease',
        original_date: buyer.date_added,
      });

      const response = await this.customer.conversionUploads.uploadConversionAdjustments({
        customer_id: this.customerId,
        conversion_adjustments: [adjustment],
        partial_failure: true,
      });

      return {
        success: true,
        buyer: buyer.email,
        previous_value: buyer.previous_value,
        new_value: buyer.conversion_value,
        response,
      };

    } catch (error) {
      const errorMessage = error.message || JSON.stringify(error, null, 2);

      logger.error('Failed to upload conversion adjustment', {
        email: buyer.email,
        previous_value: buyer.previous_value,
        new_value: buyer.conversion_value,
        error: errorMessage,
      });

      return {
        success: false,
        buyer: buyer.email,
        previous_value: buyer.previous_value,
        new_value: buyer.conversion_value,
        error: errorMessage,
      };
    }
  }

  /**
   * Upload enhanced conversions in batches with retry logic
   * Handles both new conversions and adjustments
   * @param {Array} buyers - Array of buyers with conversion values
   * @param {number} batchSize - Number of conversions per batch
   * @param {number} maxRetries - Maximum retry attempts
   * @returns {Object} Upload results
   */
  async uploadConversions(buyers, batchSize = 50, maxRetries = 3) {
    try {
      if (!this.conversionActionId) {
        // Try to find buy_form conversion action automatically
        logger.warn('GOOGLE_ADS_CONVERSION_ACTION_ID not set, attempting to find buy_form conversion');
        const conversions = await this.listConversionActions();
        const buyForm = conversions.find(c => c.name.toLowerCase().includes('buy_form'));

        if (buyForm) {
          this.conversionActionId = buyForm.id;
          logger.info(`Found buy_form conversion action: ${buyForm.id}`);
          logger.warn(`Please add GOOGLE_ADS_CONVERSION_ACTION_ID=${buyForm.id} to your .env file`);
        } else {
          throw new Error('No buy_form conversion action found. Please create one or specify GOOGLE_ADS_CONVERSION_ACTION_ID');
        }
      }

      // Separate new buyers from value adjustments
      const newBuyers = buyers.filter(b => !b.previous_value);
      const adjustedBuyers = buyers.filter(b => b.previous_value);

      logger.info(`Uploading conversions to Google Ads`, {
        total: buyers.length,
        new_conversions: newBuyers.length,
        adjustments: adjustedBuyers.length,
        batch_size: batchSize,
        max_retries: maxRetries,
      });

      const results = {
        total: buyers.length,
        successful: 0,
        failed: 0,
        new_conversions: 0,
        adjustments_success: 0,
        adjustments_failed: 0,
        with_gclid: buyers.filter(b => b.gclid).length,
        with_wbraid: buyers.filter(b => b.wbraid).length,
        with_gbraid: buyers.filter(b => b.gbraid).length,
        with_any_click_id: buyers.filter(b => b.gclid || b.wbraid || b.gbraid).length,
        email_only: buyers.filter(b => !b.gclid && !b.wbraid && !b.gbraid).length,
        errors: [],
      };

      // Process NEW conversions in batches
      if (newBuyers.length > 0) {
        logger.info(`Uploading ${newBuyers.length} new conversions`);

        for (let i = 0; i < newBuyers.length; i += batchSize) {
          const batch = newBuyers.slice(i, i + batchSize);
          logger.info(`Processing batch ${Math.floor(i / batchSize) + 1} of ${Math.ceil(newBuyers.length / batchSize)} (new conversions)`);

          for (const buyer of batch) {
            let attempt = 0;
            let success = false;

            while (attempt < maxRetries && !success) {
              attempt++;

              const result = await this.uploadConversion(buyer);

              if (result.success) {
                results.successful++;
                results.new_conversions++;
                success = true;
              } else {
                if (attempt < maxRetries) {
                  const delay = Math.pow(2, attempt) * 1000;
                  logger.warn(`Retry attempt ${attempt} for ${buyer.email} after ${delay}ms`);
                  await new Promise(resolve => setTimeout(resolve, delay));
                } else {
                  results.failed++;
                  results.errors.push({
                    email: buyer.email,
                    type: 'new_conversion',
                    error: result.error || 'Unknown error',
                  });
                }
              }
            }
          }
        }
      }

      // Process ADJUSTMENTS (value changes)
      if (adjustedBuyers.length > 0) {
        logger.info(`Uploading ${adjustedBuyers.length} conversion adjustments`);

        for (let i = 0; i < adjustedBuyers.length; i += batchSize) {
          const batch = adjustedBuyers.slice(i, i + batchSize);
          logger.info(`Processing batch ${Math.floor(i / batchSize) + 1} of ${Math.ceil(adjustedBuyers.length / batchSize)} (adjustments)`);

          for (const buyer of batch) {
            let attempt = 0;
            let success = false;

            while (attempt < maxRetries && !success) {
              attempt++;

              const result = await this.uploadConversionAdjustment(buyer);

              if (result.success) {
                results.successful++;
                results.adjustments_success++;
                success = true;
              } else {
                if (attempt < maxRetries) {
                  const delay = Math.pow(2, attempt) * 1000;
                  logger.warn(`Retry adjustment attempt ${attempt} for ${buyer.email} after ${delay}ms`);
                  await new Promise(resolve => setTimeout(resolve, delay));
                } else {
                  results.failed++;
                  results.adjustments_failed++;
                  results.errors.push({
                    email: buyer.email,
                    type: 'adjustment',
                    previous_value: buyer.previous_value,
                    new_value: buyer.conversion_value,
                    error: result.error || 'Unknown error',
                  });
                }
              }
            }
          }
        }
      }

      logger.info('Conversion upload complete', results);
      return results;

    } catch (error) {
      logger.error('Failed to upload conversions', { error: error.message });
      throw error;
    }
  }

  /**
   * Dry run - simulate upload without actually sending to Google Ads
   * @param {Array} buyers
   * @returns {Object}
   */
  async dryRunUpload(buyers) {
    logger.info(`DRY RUN: Would upload ${buyers.length} conversions`);

    const summary = {
      total: buyers.length,
      with_gclid: buyers.filter(b => b.gclid).length,
      with_wbraid: buyers.filter(b => b.wbraid).length,
      with_gbraid: buyers.filter(b => b.gbraid).length,
      with_any_click_id: buyers.filter(b => b.gclid || b.wbraid || b.gbraid).length,
      email_only: buyers.filter(b => !b.gclid && !b.wbraid && !b.gbraid).length,
      value_distribution: {},
    };

    for (const buyer of buyers) {
      const value = buyer.conversion_value;
      summary.value_distribution[value] = (summary.value_distribution[value] || 0) + 1;

      logger.debug(`DRY RUN: ${buyer.email} = $${value}`, {
        click_ids: this.getIdentifierSummary(buyer),
        gclid: buyer.gclid || 'none',
        wbraid: buyer.wbraid || 'none',
        gbraid: buyer.gbraid || 'none',
        inquiry_count: buyer.inquiry_count,
        has_loi: buyer.has_loi,
        days_since_added: Math.ceil((new Date() - new Date(buyer.date_added)) / (1000 * 60 * 60 * 24)),
      });
    }

    logger.info('DRY RUN: Summary', summary);

    return {
      total: buyers.length,
      successful: buyers.length,
      failed: 0,
      dry_run: true,
      with_gclid: summary.with_gclid,
      with_wbraid: summary.with_wbraid,
      with_gbraid: summary.with_gbraid,
      with_any_click_id: summary.with_any_click_id,
      email_only: summary.email_only,
      summary,
    };
  }
}

module.exports = GoogleAdsClient;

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
    this.accountTimeZone = process.env.TIMEZONE || 'America/Chicago';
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
   * Format a date/time in the Google Ads account timezone as 'YYYY-MM-DD HH:MM:SS±HH:MM'
   */
  formatInAccountTZ(dateInput) {
    const date = new Date(dateInput);
    const tz = this.accountTimeZone;

    // Get parts in desired TZ
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(date).reduce((acc, p) => {
      acc[p.type] = p.value; return acc;
    }, {});

    // Compute offset like ±HH:MM for the TZ at this date
    const tzDate = new Date(new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(date));
    const offsetMin = Math.round((tzDate - new Date(tzDate.toISOString().slice(0,10))) / 60000) - (new Date(date.toISOString().slice(0,10)) - new Date(date.toISOString().slice(0,10))) / 60000;
    // Fallback: compute offset from UTC by comparing to same wall-clock in UTC
    const offset = -date.getTimezoneOffset(); // in minutes for local, not TZ; better estimate below
    // Use Intl to compute offset by formatting as UTC and TZ
    const tzFormatter = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, hour: '2-digit', minute: '2-digit' });
    const [tzH, tzM] = tzFormatter.format(date).split(':').map(Number);
    const utcH = date.getUTCHours();
    const utcM = date.getUTCMinutes();
    let totalMin = (tzH * 60 + tzM) - (utcH * 60 + utcM);
    // Normalize to range -720..+840
    if (totalMin > 720) totalMin -= 1440;
    if (totalMin < -720) totalMin += 1440;
    const sign = totalMin >= 0 ? '+' : '-';
    const absMin = Math.abs(totalMin);
    const oh = String(Math.floor(absMin / 60)).padStart(2, '0');
    const om = String(absMin % 60).padStart(2, '0');

    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}${sign}${oh}:${om}`;
  }

  /**
   * Upload a single enhanced conversion
   * @param {Object} buyer - Buyer with conversion data
   * @returns {Object} Upload result
   */
  async uploadConversion(buyer) {
    try {
      if (!this.conversionActionId) {
        throw new Error('GOOGLE_ADS_CONVERSION_ACTION_ID not set in .env. The OCT flow should not create new Buyer conversions.');
      }

      // Build user identifiers - always include email for enhanced conversions
      const userIdentifiers = [
        {
          hashed_email: this.hashEmail(buyer.email),
        },
      ];

      const conversion = {
        conversion_action: `customers/${this.customerId}/conversionActions/${this.conversionActionId}`,
        conversion_date_time: this.formatInAccountTZ(buyer.date_added),
        conversion_value: buyer.conversion_value,
        currency_code: 'USD',
        user_identifiers: userIdentifiers,
      };

      // Add transaction ID (order_id) if available
      const hasValidTxnId = buyer.ads_txn_id &&
                           buyer.ads_txn_id.toLowerCase() !== 'none' &&
                           buyer.ads_txn_id.trim() !== '';
      if (hasValidTxnId) {
        conversion.order_id = buyer.ads_txn_id;
      }

      // Add click identifiers if available (direct fields, not in user_identifiers)
      // IMPORTANT: Only send ONE click identifier (Google Ads requirement)
      // Priority: GCLID > GBRAID > WBRAID (desktop/Android > iOS app > iOS web)
      if (buyer.gclid) {
        conversion.gclid = buyer.gclid;
      } else if (buyer.gbraid) {
        conversion.gbraid = buyer.gbraid;
      } else if (buyer.wbraid) {
        conversion.wbraid = buyer.wbraid;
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
      const adjustment = {
        conversion_action: `customers/${this.customerId}/conversionActions/${this.conversionActionId}`,
        adjustment_type: 'RESTATEMENT',
        adjustment_date_time: this.formatInAccountTZ(new Date()), // When the adjustment is made (account TZ)
        conversion_date_time: this.formatInAccountTZ(buyer.date_added), // Original conversion time (account TZ)
        restatement_value: {
          adjusted_value: buyer.conversion_value,
          currency_code: 'USD',
        },
      };

      // For conversion adjustments, you MUST use order_id OR click-ID pairs
      // user_identifiers (hashed email) is NOT allowed for adjustments
      // IMPORTANT: Use EITHER order_id OR click-ID pairs, not both

      // Check what identifiers we have
      const hasValidTxnId = buyer.ads_txn_id &&
                           buyer.ads_txn_id.toLowerCase() !== 'none' &&
                           buyer.ads_txn_id !== 'undefined' &&
                           buyer.ads_txn_id !== 'null' &&
                           buyer.ads_txn_id.trim() !== '';

      const hasClickId = buyer.gclid || buyer.gbraid || buyer.wbraid;

      // Priority: Transaction ID > Click ID
      if (hasValidTxnId) {
        // Use transaction ID (preferred method for WEBPAGE conversions)
        adjustment.order_id = buyer.ads_txn_id;
      } else if (hasClickId) {
        // Use click-ID + time pairs as fallback
        // IMPORTANT: Only send ONE click identifier
        // Priority: GCLID > GBRAID > WBRAID (desktop/Android > iOS app > iOS web)
        if (buyer.gclid) {
          adjustment.gclid_date_time_pair = {
            gclid: buyer.gclid,
            conversion_date_time: adjustment.conversion_date_time,
          };
        } else if (buyer.gbraid) {
          adjustment.gbraid_date_time_pair = {
            gbraid: buyer.gbraid,
            conversion_date_time: adjustment.conversion_date_time,
          };
        } else if (buyer.wbraid) {
          adjustment.wbraid_date_time_pair = {
            wbraid: buyer.wbraid,
            conversion_date_time: adjustment.conversion_date_time,
          };
        }
      } else {
        // No valid identifier - this will fail
        // But we include user_identifiers so Google can give us a better error message
        adjustment.user_identifiers = [{
          hashed_email: this.hashEmail(buyer.email),
        }];
      }

      logger.debug('Uploading conversion adjustment', {
        email: buyer.email,
        previous_value: buyer.previous_value,
        new_value: buyer.conversion_value,
        change: buyer.conversion_value > buyer.previous_value ? 'increase' : 'decrease',
        original_date: buyer.date_added,
        has_gclid: !!buyer.gclid,
        has_wbraid: !!buyer.wbraid,
        has_gbraid: !!buyer.gbraid,
        has_ads_txn_id: !!buyer.ads_txn_id,
      });

      const response = await this.customer.conversionAdjustmentUploads.uploadConversionAdjustments({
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
   * Check if a buyer has valid identifiers for conversion upload
   * @param {Object} buyer
   * @returns {boolean}
   */
  hasValidIdentifiers(buyer) {
    // For WEBPAGE conversion actions, ONLY transaction IDs work for adjustments
    // Click ID pairs (GCLID/GBRAID/WBRAID) are NOT supported for WEBPAGE adjustments
    // This is a Google Ads API limitation for the conversion action type

    // Check for valid transaction ID
    const hasValidTxnId = buyer.ads_txn_id &&
                         buyer.ads_txn_id.toLowerCase() !== 'none' &&
                         buyer.ads_txn_id !== 'undefined' &&
                         buyer.ads_txn_id !== 'null' &&
                         buyer.ads_txn_id.trim() !== '';

    // ONLY accept transaction IDs for WEBPAGE conversion adjustments
    return hasValidTxnId;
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
        // Resolve the exact website action if not provided
        logger.warn('GOOGLE_ADS_CONVERSION_ACTION_ID not set, attempting to resolve "PPC Buyer Lead Signup (GTM)"');
        const conversions = await this.listConversionActions();
        const target = conversions.find(c => c.name === 'PPC Buyer Lead Signup (GTM)');
        if (target) {
          this.conversionActionId = target.id;
          logger.info(`Resolved PPC Buyer Lead Signup (GTM): ${target.id}`);
          logger.warn(`Please add GOOGLE_ADS_CONVERSION_ACTION_ID=${target.id} to your .env file`);
        } else {
          throw new Error('Conversion action "PPC Buyer Lead Signup (GTM)" not found. Set GOOGLE_ADS_CONVERSION_ACTION_ID.');
        }
      }

      // Filter buyers to only those with valid identifiers
      const buyersWithIdentifiers = buyers.filter(b => this.hasValidIdentifiers(b));
      const buyersWithoutIdentifiers = buyers.filter(b => !this.hasValidIdentifiers(b));

      if (buyersWithoutIdentifiers.length > 0) {
        logger.warn(`Skipping ${buyersWithoutIdentifiers.length} buyers without valid identifiers (no transaction ID or click ID)`, {
          skipped_count: buyersWithoutIdentifiers.length,
          total_count: buyers.length,
          sample_emails: buyersWithoutIdentifiers.slice(0, 5).map(b => b.email),
        });
      }

      if (buyersWithIdentifiers.length === 0) {
        logger.warn('No buyers with valid identifiers to upload');
        return {
          total: buyers.length,
          successful: 0,
          failed: 0,
          skipped: buyersWithoutIdentifiers.length,
          new_conversions: 0,
          adjustments_success: 0,
          adjustments_failed: 0,
          errors: ['No buyers with valid identifiers (transaction ID or click ID required)'],
        };
      }

      // Separate new buyers from existing buyers with value changes
      const newBuyers = buyersWithIdentifiers.filter(b => b.is_new);
      const adjustedBuyers = buyersWithIdentifiers.filter(b => !b.is_new);

      logger.info(`Upload strategy:`, {
        total: buyersWithIdentifiers.length,
        new_conversions: newBuyers.length,
        adjustments: adjustedBuyers.length,
        batch_size: batchSize,
        max_retries: maxRetries,
      });

      const results = {
        total: buyers.length,
        successful: 0,
        failed: 0,
        skipped: buyersWithoutIdentifiers.length,
        new_conversions: 0,
        adjustments_success: 0,
        adjustments_failed: 0,
        with_gclid: buyersWithIdentifiers.filter(b => b.gclid).length,
        with_wbraid: buyersWithIdentifiers.filter(b => b.wbraid).length,
        with_gbraid: buyersWithIdentifiers.filter(b => b.gbraid).length,
        with_any_click_id: buyersWithIdentifiers.filter(b => b.gclid || b.wbraid || b.gbraid).length,
        with_ads_txn_id: buyersWithIdentifiers.filter(b => b.ads_txn_id && b.ads_txn_id.toLowerCase() !== 'none' && b.ads_txn_id.trim() !== '').length,
        email_only: buyersWithoutIdentifiers.length,
        errors: [],
      };

      // Process NEW CONVERSIONS first
      if (newBuyers.length > 0) {
        logger.info(`Uploading ${newBuyers.length} new conversions`);

        for (let i = 0; i < newBuyers.length; i += batchSize) {
          const batch = newBuyers.slice(i, i + batchSize);
          logger.info(`Processing batch ${Math.floor(i / batchSize) + 1} of ${Math.ceil(newBuyers.length / batchSize)} (new conversions)`);

          // Upload each conversion individually to track success/failure
          for (const buyer of batch) {
            try {
              const result = await this.uploadConversion(buyer);
              if (result.success) {
                results.successful++;
                results.new_conversions++;
              } else {
                results.failed++;
                results.errors.push({
                  type: 'new_conversion_failed',
                  email: buyer.email,
                  error: result.error,
                });
              }
            } catch (error) {
              results.failed++;
              results.errors.push({
                type: 'new_conversion_error',
                email: buyer.email,
                error: error.message,
              });
              logger.error(`Failed to upload new conversion for ${buyer.email}`, {
                error: error.message,
              });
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

          // Build batch adjustments
          const adjustments = batch.map(buyer => {
            const conversionDateTime = this.formatInAccountTZ(buyer.date_added);

            // Base adjustment structure (without conversion_date_time yet)
            const adj = {
              conversion_action: `customers/${this.customerId}/conversionActions/${this.conversionActionId}`,
              adjustment_type: 'RESTATEMENT',
              adjustment_date_time: this.formatInAccountTZ(new Date()),
              restatement_value: {
                adjusted_value: buyer.conversion_value,
                currency_code: 'USD',
              },
            };

            // For conversion adjustments, MUST use order_id OR click-ID pairs
            // user_identifiers (hashed email) is NOT allowed
            // IMPORTANT: conversion_date_time placement depends on identifier type

            // Check what identifiers we have
            const hasValidTxnId = buyer.ads_txn_id &&
                                 buyer.ads_txn_id.toLowerCase() !== 'none' &&
                                 buyer.ads_txn_id !== 'undefined' &&
                                 buyer.ads_txn_id !== 'null' &&
                                 buyer.ads_txn_id.trim() !== '';

            const hasClickId = buyer.gclid || buyer.gbraid || buyer.wbraid;

            // Priority: Transaction ID > Click ID
            if (hasValidTxnId) {
              // Use transaction ID (preferred method for WEBPAGE conversions)
              // For order_id: set conversion_date_time at top level
              adj.order_id = buyer.ads_txn_id;
              adj.conversion_date_time = conversionDateTime;
            } else if (hasClickId) {
              // Use click-ID + time pairs as fallback
              // For click IDs: conversion_date_time goes INSIDE the pair, NOT at top level
              // Priority: GCLID > GBRAID > WBRAID
              if (buyer.gclid) {
                adj.gclid_date_time_pair = { gclid: buyer.gclid, conversion_date_time: conversionDateTime };
              } else if (buyer.gbraid) {
                adj.gbraid_date_time_pair = { gbraid: buyer.gbraid, conversion_date_time: conversionDateTime };
              } else if (buyer.wbraid) {
                adj.wbraid_date_time_pair = { wbraid: buyer.wbraid, conversion_date_time: conversionDateTime };
              }
            } else {
              // No valid identifier - will fail but provide error context
              adj.user_identifiers = [{ hashed_email: this.hashEmail(buyer.email) }];
            }

            return adj;
          });

          // DEBUG: Log the exact payload structure being sent
          logger.debug('Batch adjustments payload:', {
            count: adjustments.length,
            sample: adjustments[0],
          });

          // Retry the whole batch on transient errors (simple strategy)
          let attempt = 0;
          let success = false;
          while (attempt < maxRetries && !success) {
            attempt++;
            try {
              const response = await this.customer.conversionAdjustmentUploads.uploadConversionAdjustments({
                customer_id: this.customerId,
                conversion_adjustments: adjustments,
                partial_failure: true,
              });

              // Inspect partial failures if present
              if (response.partial_failure_error) {
                // API returned partial failures - log details
                logger.error('Conversion adjustment batch had partial failures', {
                  batch_size: batch.length,
                  error_code: response.partial_failure_error.code,
                  error_message: response.partial_failure_error.message,
                });

                // Try to decode error details if available
                if (response.partial_failure_error.details && response.partial_failure_error.details.length > 0) {
                  for (const detail of response.partial_failure_error.details) {
                    if (detail.value && Buffer.isBuffer(detail.value)) {
                      const decoded = detail.value.toString('utf8');
                      logger.error('Partial failure detail', {
                        type_url: detail.type_url,
                        decoded_message: decoded.match(/[A-Za-z0-9 _.,!?'-]+/g)?.join(' ') || 'Could not decode',
                      });
                    }
                  }
                }

                // All items in batch failed
                results.failed += batch.length;
                results.adjustments_failed += batch.length;
                results.errors.push({
                  type: 'batch_adjustment_partial_failure',
                  error: response.partial_failure_error.message || 'Partial failure',
                  batch_size: batch.length,
                });
              } else {
                // Success - no partial failures
                results.successful += batch.length;
                results.adjustments_success += batch.length;
              }
              success = true;
            } catch (err) {
              if (attempt < maxRetries) {
                const delay = Math.pow(2, attempt) * 1000;
                logger.warn(`Retry adjustment batch attempt ${attempt} after ${delay}ms`, { error: err.message });
                await new Promise(resolve => setTimeout(resolve, delay));
              } else {
                results.failed += batch.length;
                results.adjustments_failed += batch.length;
                results.errors.push({ type: 'batch_adjustment', error: err.message || 'Unknown error' });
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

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

      // Build user identifiers - always include email, add gclid if available
      const userIdentifiers = [
        {
          hashed_email: this.hashEmail(buyer.email),
        },
      ];

      // Add gclid if available (provides stronger matching)
      if (buyer.gclid) {
        userIdentifiers.push({
          gclid: buyer.gclid,
        });
      }

      const conversion = {
        conversion_action: `customers/${this.customerId}/conversionActions/${this.conversionActionId}`,
        conversion_date_time: new Date(buyer.date_added).toISOString(),
        conversion_value: buyer.conversion_value,
        currency_code: 'USD',
        user_identifiers: userIdentifiers,
      };

      logger.debug('Uploading conversion', {
        email: buyer.email,
        gclid: buyer.gclid || 'not available',
        value: buyer.conversion_value,
        date: buyer.date_added,
        identifiers: userIdentifiers.length,
        customer_id: this.customerId,
        conversion_action_id: this.conversionActionId,
        conversion_action_resource: conversion.conversion_action,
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
        response,
      };

    } catch (error) {
      // Properly serialize error object
      const errorMessage = error.message || JSON.stringify(error, null, 2);

      logger.error('Failed to upload conversion', {
        email: buyer.email,
        gclid: buyer.gclid || 'not available',
        error: errorMessage,
        error_full: JSON.stringify(error, Object.getOwnPropertyNames(error), 2),
      });

      return {
        success: false,
        buyer: buyer.email,
        value: buyer.conversion_value,
        has_gclid: !!buyer.gclid,
        error: errorMessage,
      };
    }
  }

  /**
   * Upload enhanced conversions in batches with retry logic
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

      logger.info(`Uploading ${buyers.length} conversions to Google Ads`, {
        batch_size: batchSize,
        max_retries: maxRetries,
      });

      const results = {
        total: buyers.length,
        successful: 0,
        failed: 0,
        with_gclid: buyers.filter(b => b.gclid).length,
        email_only: buyers.filter(b => !b.gclid).length,
        errors: [],
      };

      // Process in batches
      for (let i = 0; i < buyers.length; i += batchSize) {
        const batch = buyers.slice(i, i + batchSize);
        logger.info(`Processing batch ${Math.floor(i / batchSize) + 1} of ${Math.ceil(buyers.length / batchSize)}`);

        // Upload each conversion with retry logic
        for (const buyer of batch) {
          let attempt = 0;
          let success = false;

          while (attempt < maxRetries && !success) {
            attempt++;

            const result = await this.uploadConversion(buyer);

            if (result.success) {
              results.successful++;
              success = true;
            } else {
              if (attempt < maxRetries) {
                const delay = Math.pow(2, attempt) * 1000; // Exponential backoff
                logger.warn(`Retry attempt ${attempt} for ${buyer.email} after ${delay}ms`);
                await new Promise(resolve => setTimeout(resolve, delay));
              } else {
                results.failed++;
                results.errors.push({
                  email: buyer.email,
                  error: result.error || 'Unknown error',
                });
                logger.error('Final failure after all retries', {
                  email: buyer.email,
                  error: result.error,
                });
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
      email_only: buyers.filter(b => !b.gclid).length,
      value_distribution: {},
    };

    for (const buyer of buyers) {
      const value = buyer.conversion_value;
      summary.value_distribution[value] = (summary.value_distribution[value] || 0) + 1;

      logger.debug(`DRY RUN: ${buyer.email} = $${value}`, {
        gclid: buyer.gclid || 'not available',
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
      email_only: summary.email_only,
      summary,
    };
  }
}

module.exports = GoogleAdsClient;

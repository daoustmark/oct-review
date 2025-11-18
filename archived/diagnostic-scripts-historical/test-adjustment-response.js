#!/usr/bin/env node
require('dotenv').config();

const GoogleAdsClient = require('./src/lib/googleAds');
const logger = require('./src/lib/logger');

/**
 * Test script to inspect actual Google Ads API response for conversion adjustments
 * This will help us see what the API returns (including partial failures)
 */
async function testAdjustmentResponse() {
  try {
    logger.info('Testing Google Ads Conversion Adjustment API response');

    const googleAdsClient = new GoogleAdsClient();
    await googleAdsClient.initialize();

    // Create a test adjustment with a known email (from your state file)
    const testBuyer = {
      email: '2dilpatel@gmail.com', // From your logs
      date_added: '2025-08-01T10:00:00-05:00',
      conversion_value: 50,
      previous_value: 0.01,
      inquiry_count: 0,
      has_loi: false,
      gclid: null, // Email-only matching
    };

    logger.info('Creating test adjustment', {
      email: testBuyer.email,
      previous_value: testBuyer.previous_value,
      new_value: testBuyer.conversion_value,
    });

    // Build adjustment
    const adjustment = {
      conversion_action: `customers/${googleAdsClient.customerId}/conversionActions/${googleAdsClient.conversionActionId}`,
      adjustment_type: 'RESTATEMENT',
      adjustment_date_time: googleAdsClient.formatInAccountTZ(new Date()),
      conversion_date_time: googleAdsClient.formatInAccountTZ(testBuyer.date_added),
      restatement_value: {
        adjusted_value: testBuyer.conversion_value,
        currency_code: 'USD',
      },
      user_identifiers: [
        {
          hashed_email: googleAdsClient.hashEmail(testBuyer.email),
        },
      ],
    };

    logger.info('Adjustment payload:', JSON.stringify(adjustment, null, 2));

    // Upload and inspect full response
    const response = await googleAdsClient.customer.conversionAdjustmentUploads.uploadConversionAdjustments({
      customer_id: googleAdsClient.customerId,
      conversion_adjustments: [adjustment],
      partial_failure: true,
    });

    logger.info('=== FULL API RESPONSE ===');
    logger.info(JSON.stringify(response, null, 2));

    // Check for partial failure error
    if (response.partial_failure_error) {
      logger.error('Partial failure error detected!', {
        code: response.partial_failure_error.code,
        message: response.partial_failure_error.message,
        details: response.partial_failure_error.details,
      });

      // Parse details to see which specific adjustments failed
      if (response.partial_failure_error.details) {
        logger.info('Failure details:', JSON.stringify(response.partial_failure_error.details, null, 2));
      }
    } else {
      logger.info('No partial_failure_error in response - adjustment may have succeeded');
    }

    // Check results
    if (response.results) {
      logger.info(`Results count: ${response.results.length}`);
      response.results.forEach((result, index) => {
        logger.info(`Result ${index}:`, JSON.stringify(result, null, 2));
      });
    }

  } catch (error) {
    logger.error('Test failed', {
      error: error.message,
      stack: error.stack,
      response: error.response?.data,
    });
  }
}

testAdjustmentResponse();

/**
 * Test Script: Upload Recent Conversions (Nov 15-18, 2025)
 *
 * Purpose: Test conversion uploads for buyers who joined during the window
 * where transaction ID fixes are in place. This will help us understand:
 *
 * 1. Are transaction IDs being sent to Google Ads now?
 * 2. Can Google Ads match conversions with transaction IDs?
 * 3. What does Google Ads say about these uploads?
 *
 * Test Window: Nov 15, 2025 - Nov 18, 2025 (last Friday through today)
 */

require('dotenv').config();
const ActiveCampaignClient = require('./src/lib/activecampaign');
const Database = require('./src/lib/database');
const GoogleAdsClient = require('./src/lib/googleAds');
const { calculateConversionValues } = require('./src/lib/calculator');
const logger = require('./src/lib/logger');

// Set test date range
const TEST_START_DATE = new Date('2025-11-15T00:00:00Z'); // Last Friday
const TEST_END_DATE = new Date('2025-11-18T23:59:59Z');   // Today

async function main() {
  let database = null;

  try {
    logger.info('========================================');
    logger.info('TEST: Recent Conversion Upload (Nov 15-18)');
    logger.info('========================================');
    logger.info(`Test window: ${TEST_START_DATE.toISOString()} to ${TEST_END_DATE.toISOString()}`);

    // Initialize clients
    logger.info('Initializing API clients...');
    const acClient = new ActiveCampaignClient();
    const googleAdsClient = new GoogleAdsClient();
    database = new Database();

    await database.connect();
    await googleAdsClient.initialize();

    // Step 1: Fetch ALL buyers from ActiveCampaign (within 90-day window)
    logger.info('\n--- Step 1: Fetching buyers from ActiveCampaign ---');
    const allBuyers = await acClient.fetchBuyerContacts();
    logger.info(`Fetched ${allBuyers.length} total buyers from ActiveCampaign`);

    // Step 2: Filter to only buyers who joined in our test window
    logger.info('\n--- Step 2: Filtering to test window (Nov 15-18) ---');
    const testBuyers = allBuyers.filter(buyer => {
      const joinDate = new Date(buyer.date_added);
      return joinDate >= TEST_START_DATE && joinDate <= TEST_END_DATE;
    });

    logger.info(`Found ${testBuyers.length} buyers who joined between Nov 15-18`, {
      total_buyers: allBuyers.length,
      test_buyers: testBuyers.length,
      test_start: TEST_START_DATE.toISOString(),
      test_end: TEST_END_DATE.toISOString(),
    });

    if (testBuyers.length === 0) {
      logger.warn('No buyers found in test window. Exiting.');
      return;
    }

    // Step 3: Check transaction ID coverage
    logger.info('\n--- Step 3: Analyzing transaction ID coverage ---');
    const withTxnId = testBuyers.filter(b =>
      b.ads_txn_id &&
      b.ads_txn_id.toLowerCase() !== 'none' &&
      b.ads_txn_id.trim() !== ''
    );
    const withGclid = testBuyers.filter(b => b.gclid);
    const withAnyId = testBuyers.filter(b =>
      (b.ads_txn_id && b.ads_txn_id.toLowerCase() !== 'none' && b.ads_txn_id.trim() !== '') ||
      b.gclid ||
      b.wbraid ||
      b.gbraid
    );

    logger.info('Identifier coverage:', {
      total_buyers: testBuyers.length,
      with_transaction_id: withTxnId.length,
      with_gclid: withGclid.length,
      with_any_identifier: withAnyId.length,
      txn_id_rate: `${((withTxnId.length / testBuyers.length) * 100).toFixed(1)}%`,
      gclid_rate: `${((withGclid.length / testBuyers.length) * 100).toFixed(1)}%`,
    });

    // Show sample buyer details
    logger.info('\nSample buyer details (first 5):');
    testBuyers.slice(0, 5).forEach((buyer, idx) => {
      logger.info(`  ${idx + 1}. ${buyer.email}`, {
        date_added: buyer.date_added,
        has_txn_id: !!(buyer.ads_txn_id && buyer.ads_txn_id.toLowerCase() !== 'none'),
        txn_id: buyer.ads_txn_id || 'none',
        has_gclid: !!buyer.gclid,
        gclid: buyer.gclid ? `${buyer.gclid.substring(0, 20)}...` : 'none',
      });
    });

    // Step 4: Enrich with MySQL data
    logger.info('\n--- Step 4: Enriching with MySQL data (inquiries, LOIs) ---');
    const enrichedBuyers = await database.enrichBuyers(testBuyers);
    logger.info(`Enriched ${enrichedBuyers.length} buyers with database data`);

    // Step 5: Calculate conversion values
    logger.info('\n--- Step 5: Calculating conversion values ---');
    const buyersWithValues = calculateConversionValues(enrichedBuyers);

    const valueDistribution = {};
    buyersWithValues.forEach(b => {
      const val = b.conversion_value;
      valueDistribution[val] = (valueDistribution[val] || 0) + 1;
    });
    logger.info('Value distribution:', valueDistribution);

    // Step 6: Filter to uploadable buyers (those with transaction IDs)
    logger.info('\n--- Step 6: Filtering to uploadable buyers ---');
    const uploadableBuyers = buyersWithValues.filter(b =>
      googleAdsClient.hasValidIdentifiers(b)
    );
    const skippedBuyers = buyersWithValues.filter(b =>
      !googleAdsClient.hasValidIdentifiers(b)
    );

    logger.info(`Uploadable: ${uploadableBuyers.length}, Skipped: ${skippedBuyers.length}`, {
      uploadable: uploadableBuyers.length,
      skipped: skippedBuyers.length,
      skip_reason: 'Missing transaction ID (required for WEBPAGE conversion adjustments)',
    });

    if (uploadableBuyers.length === 0) {
      logger.warn('\n⚠️  NO UPLOADABLE BUYERS FOUND');
      logger.warn('This means none of the buyers in this window have transaction IDs.');
      logger.warn('Possible reasons:');
      logger.warn('1. GTM fix not yet deployed');
      logger.warn('2. No form submissions during this window');
      logger.warn('3. Transaction ID capture failing');
      return;
    }

    // Show what we're about to upload
    logger.info('\n--- Uploadable buyer details ---');
    uploadableBuyers.forEach((buyer, idx) => {
      logger.info(`  ${idx + 1}. ${buyer.email}`, {
        value: `$${buyer.conversion_value}`,
        txn_id: buyer.ads_txn_id,
        inquiries: buyer.inquiry_count,
        has_loi: buyer.has_loi,
        days_old: Math.ceil((new Date() - new Date(buyer.date_added)) / (1000 * 60 * 60 * 24)),
      });
    });

    // Step 7: Upload to Google Ads
    logger.info('\n--- Step 7: Uploading conversions to Google Ads ---');
    logger.info(`Uploading ${uploadableBuyers.length} conversion adjustments...`);

    const uploadResults = await googleAdsClient.uploadConversions(uploadableBuyers);

    // Step 8: Report results
    logger.info('\n========================================');
    logger.info('UPLOAD RESULTS');
    logger.info('========================================');

    logger.info('\nSummary:', {
      total_in_window: testBuyers.length,
      uploadable: uploadableBuyers.length,
      skipped: skippedBuyers.length,
      successful: uploadResults.successful,
      failed: uploadResults.failed,
      adjustments_success: uploadResults.adjustments_success,
      adjustments_failed: uploadResults.adjustments_failed,
    });

    logger.info('\nIdentifier breakdown:', {
      with_transaction_id: uploadResults.with_ads_txn_id,
      with_gclid: uploadResults.with_gclid,
      with_wbraid: uploadResults.with_wbraid,
      with_gbraid: uploadResults.with_gbraid,
    });

    if (uploadResults.errors && uploadResults.errors.length > 0) {
      logger.error('\n❌ Errors encountered:');
      uploadResults.errors.forEach((error, idx) => {
        logger.error(`  ${idx + 1}. ${error.type}: ${error.error}`);
      });
    }

    if (uploadResults.adjustments_success > 0) {
      logger.info('\n✅ SUCCESS!');
      logger.info(`${uploadResults.adjustments_success} conversions uploaded successfully`);
      logger.info('\nNext steps:');
      logger.info('1. Wait 24-48 hours for Google Ads to process');
      logger.info('2. Check Google Ads UI for conversions');
      logger.info('3. Run calculate-match-rate.js to see match rate');
    } else {
      logger.warn('\n⚠️  NO SUCCESSFUL UPLOADS');
      logger.warn('Check the errors above to understand why uploads failed.');
    }

    logger.info('\n========================================');

  } catch (error) {
    logger.error('Test script failed', {
      error: error.message,
      stack: error.stack,
    });
    throw error;
  } finally {
    if (database) {
      await database.disconnect();
    }
  }
}

// Run the test
main()
  .then(() => {
    logger.info('Test complete');
    process.exit(0);
  })
  .catch(error => {
    logger.error('Test failed', { error: error.message });
    process.exit(1);
  });

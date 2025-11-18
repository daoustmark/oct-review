#!/usr/bin/env node
require('dotenv').config();

const ActiveCampaignClient = require('./lib/activecampaign');
const Database = require('./lib/database');
const { calculateConversionValues } = require('./lib/calculator');
const StateManager = require('./lib/state');
const GoogleAdsClient = require('./lib/googleAds');
const logger = require('./lib/logger');

/**
 * Main application workflow
 */
async function main() {
  const startTime = Date.now();

  logger.info('========================================');
  logger.info('Google Ads Enhanced Conversions Sync');
  logger.info('========================================');

  // Configuration
  const isDryRun = process.env.DRY_RUN === 'true';
  const testLimit = parseInt(process.env.TEST_LIMIT) || 0;

  logger.info('Configuration', {
    dry_run: isDryRun,
    test_limit: testLimit || 'no limit',
    timezone: process.env.TIMEZONE,
  });

  let db = null;

  try {
    // Step 1: Initialize services
    logger.info('Step 1: Initializing services');
    const acClient = new ActiveCampaignClient();
    const stateManager = new StateManager();
    db = new Database();

    // Only initialize Google Ads client if not in dry-run mode
    let googleAdsClient = null;
    if (!isDryRun) {
      googleAdsClient = new GoogleAdsClient();
    }

    // Load state file
    await stateManager.load();

    // Show previous stats
    const previousStats = stateManager.getStats();
    logger.info('Previous run statistics', previousStats);

    // Step 2: Fetch buyers from ActiveCampaign
    // Note: API now filters to 90-day window with filters[created_after] parameter
    logger.info('Step 2: Fetching buyers from ActiveCampaign');
    const buyers = await acClient.fetchBuyerContacts(testLimit);

    if (buyers.length === 0) {
      logger.warn('No buyers found within 90-day attribution window. Exiting.');
      return;
    }

    logger.info(`Processing ${buyers.length} buyers within 90-day attribution window`);

    // Step 3: Connect to database and enrich buyer data
    logger.info('Step 3: Connecting to database and enriching buyer data');
    await db.connect();
    const enrichedBuyers = await db.enrichBuyers(buyers);

    // Step 4: Calculate conversion values
    logger.info('Step 4: Calculating conversion values');
    const buyersWithValues = calculateConversionValues(enrichedBuyers);

    // Step 5: Find buyers with changed values
    logger.info('Step 5: Comparing with previous state');
    const changedBuyers = stateManager.findChangedBuyers(buyersWithValues);

    if (changedBuyers.length === 0) {
      logger.info('No changes detected. Nothing to upload.');
    } else {
      logger.info(`Found ${changedBuyers.length} buyers with changed values`);

      // Log sample of changes
      const sampleSize = Math.min(10, changedBuyers.length);
      logger.info(`Sample of buyers (first ${sampleSize}):`);
      changedBuyers.slice(0, sampleSize).forEach(b => {
        logger.info(`  ${b.email}`, {
          conversion_value: `$${b.conversion_value}`,
          inquiry_count: b.inquiry_count,
          has_loi: b.has_loi,
          has_gclid: !!b.gclid,
          days_since_added: Math.ceil((new Date() - new Date(b.date_added)) / (1000 * 60 * 60 * 24)),
          previous_value: b.previous_value ? `$${b.previous_value}` : 'new buyer',
        });
      });

      // Step 6: Upload to Google Ads
      if (isDryRun) {
        logger.info('Step 6: DRY RUN - Skipping Google Ads upload');

        // Show distribution summary
        const valueCounts = {};
        changedBuyers.forEach(b => {
          valueCounts[b.conversion_value] = (valueCounts[b.conversion_value] || 0) + 1;
        });

        // Check identifier coverage
        const withValidTxnId = changedBuyers.filter(b => {
          return b.ads_txn_id &&
                 b.ads_txn_id.toLowerCase() !== 'none' &&
                 b.ads_txn_id !== 'undefined' &&
                 b.ads_txn_id !== 'null' &&
                 b.ads_txn_id.trim() !== '';
        }).length;

        const withClickId = changedBuyers.filter(b => b.gclid || b.gbraid || b.wbraid).length;
        const withValidIdentifiers = changedBuyers.filter(b => {
          const hasTxn = b.ads_txn_id &&
                        b.ads_txn_id.toLowerCase() !== 'none' &&
                        b.ads_txn_id !== 'undefined' &&
                        b.ads_txn_id !== 'null' &&
                        b.ads_txn_id.trim() !== '';
          const hasClick = b.gclid || b.gbraid || b.wbraid;
          return hasTxn || hasClick;
        }).length;

        const wouldBeSkipped = changedBuyers.length - withValidIdentifiers;

        logger.info('Conversion value distribution:', {
          total: changedBuyers.length,
          with_transaction_id: withValidTxnId,
          with_click_id: withClickId,
          with_valid_identifiers: withValidIdentifiers,
          would_be_skipped: wouldBeSkipped,
          values: valueCounts,
        });

        if (wouldBeSkipped > 0) {
          logger.warn(`${wouldBeSkipped} buyers would be skipped (no transaction ID or click ID)`);
        }

        logger.info('Step 7: Skipping state update (dry run)');
      } else {
        logger.info('Step 6: Uploading to Google Ads');
        await googleAdsClient.initialize();
        const uploadResults = await googleAdsClient.uploadConversions(changedBuyers);
        logger.info('Upload results', uploadResults);

        // Step 7: Update state file
        if (uploadResults.successful > 0) {
          logger.info('Step 7: Updating state file');
          const successfulBuyers = changedBuyers.filter((buyer, index) => {
            return index < uploadResults.successful;
          });
          stateManager.markAsUploaded(successfulBuyers);
          await stateManager.save();

          const newStats = stateManager.getStats();
          logger.info('Updated statistics', newStats);
        }
      }
    }

    // Summary
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    logger.info('========================================');
    logger.info(`Sync completed successfully in ${duration}s`);
    logger.info('========================================');

  } catch (error) {
    logger.error('Fatal error during sync', {
      error: error.message,
      stack: error.stack,
    });
    process.exit(1);
  } finally {
    // Cleanup
    if (db) {
      await db.disconnect();
    }
  }
}

/**
 * Helper command to list Google Ads conversion actions
 */
async function listConversions() {
  logger.info('Listing Google Ads conversion actions');

  try {
    const googleAdsClient = new GoogleAdsClient();
    await googleAdsClient.initialize();
    const conversions = await googleAdsClient.listConversionActions();

    console.log('\nAvailable Conversion Actions:');
    console.log('========================================');
    for (const conv of conversions) {
      console.log(`Name: ${conv.name}`);
      console.log(`ID: ${conv.id}`);
      console.log(`Type: ${conv.type}`);
      console.log(`Category: ${conv.category}`);
      console.log('---');
    }
    console.log('\nAdd the ID of your desired conversion to .env as:');
    console.log('GOOGLE_ADS_CONVERSION_ACTION_ID=<id>');

  } catch (error) {
    logger.error('Failed to list conversions', { error: error.message });
    process.exit(1);
  }
}

// CLI handling
const command = process.argv[2];

if (command === 'list-conversions') {
  listConversions();
} else if (command === 'help' || command === '--help' || command === '-h') {
  console.log(`
Google Ads Enhanced Conversions - Buyer Lead Scoring System

Usage:
  node src/index.js              Run the sync process
  node src/index.js list-conversions   List available conversion actions
  node src/index.js help         Show this help message

Environment Variables (set in .env):
  DRY_RUN=true                   Simulate upload without sending to Google Ads
  TEST_LIMIT=10                  Limit to N buyers for testing
  LOG_LEVEL=info                 Logging level (error, warn, info, debug)

  AC_BASE_URL                    ActiveCampaign API URL
  AC_API_KEY                     ActiveCampaign API key
  AC_LIST_ID                     ActiveCampaign list ID for PPC buyers

  GOOGLE_ADS_DEVELOPER_TOKEN     Google Ads developer token
  GOOGLE_ADS_CUSTOMER_ID         Google Ads customer ID
  GOOGLE_ADS_CONVERSION_ACTION_ID  Conversion action ID
  GOOGLE_SERVICE_ACCOUNT_PATH    Path to service account JSON

  SSH_USER, SSH_HOST, SSH_KEY    MySQL SSH tunnel settings
  DB_USER, DB_NAME, DB_PASSWORD  MySQL credentials

Examples:
  # Test with 5 buyers in dry-run mode
  DRY_RUN=true TEST_LIMIT=5 node src/index.js

  # Run full sync
  DRY_RUN=false node src/index.js

  # Find conversion action ID
  node src/index.js list-conversions
  `);
} else {
  main();
}

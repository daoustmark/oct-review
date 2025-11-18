require('dotenv').config();
const GoogleAdsClient = require('./src/lib/googleAds');
const logger = require('./src/lib/logger');

/**
 * Query Google Ads to see if conversions with transaction IDs are being received
 */
async function verifyTransactionIds() {
  console.log('========================================');
  console.log('Google Ads Transaction ID Verification');
  console.log('========================================\n');

  try {
    const googleAds = new GoogleAdsClient();
    await googleAds.initialize();

    const conversionActionId = process.env.GOOGLE_ADS_CONVERSION_ACTION_ID;

    if (!conversionActionId) {
      throw new Error('GOOGLE_ADS_CONVERSION_ACTION_ID not set in .env');
    }

    console.log('Querying Google Ads for recent conversions...\n');
    console.log('Conversion Action ID:', conversionActionId);
    console.log('Looking back: 30 days\n');

    // Query for conversions with transaction IDs
    const query = `
      SELECT
        conversion_action.id,
        conversion_action.name,
        segments.conversion_action,
        segments.conversion_action_name,
        segments.date,
        segments.external_conversion_source,
        metrics.conversions,
        metrics.all_conversions
      FROM conversion_action
      WHERE conversion_action.id = ${conversionActionId}
        AND segments.date DURING LAST_30_DAYS
      ORDER BY segments.date DESC
    `;

    const results = await googleAds.customer.query(query);

    console.log('=== CONVERSION DATA FROM GOOGLE ADS ===\n');

    let totalConversions = 0;
    const dateMap = {};

    for (const row of results) {
      const date = row.segments.date;
      const conversions = parseFloat(row.metrics.conversions || 0);

      if (conversions > 0) {
        dateMap[date] = (dateMap[date] || 0) + conversions;
        totalConversions += conversions;
      }
    }

    if (totalConversions === 0) {
      console.log('❌ NO CONVERSIONS FOUND in last 30 days');
      console.log('\nPossible reasons:');
      console.log('1. Conversions have not been uploaded yet');
      console.log('2. Conversion action ID is incorrect');
      console.log('3. Conversions are still processing (wait 6-24 hours)');
      console.log('4. Match rate is 0% (no conversions matched)');
    } else {
      console.log(`✅ Found ${totalConversions} conversions in last 30 days\n`);
      console.log('Conversions by date:');

      const sortedDates = Object.keys(dateMap).sort().reverse();
      sortedDates.forEach(date => {
        console.log(`  ${date}: ${dateMap[date]} conversions`);
      });
    }

    console.log('\n=== CHECKING FOR TRANSACTION ID UPLOADS ===\n');

    // Now query the state file to see what we've uploaded
    const StateManager = require('./src/lib/state');
    const stateManager = new StateManager();
    await stateManager.load();

    const buyers = Object.entries(stateManager.state.buyers);
    const buyersWithTxnId = buyers.filter(([email, data]) => data.ads_txn_id);

    console.log('Buyers in state file:', buyers.length);
    console.log('Buyers with transaction IDs in state:', buyersWithTxnId.length);

    if (buyersWithTxnId.length === 0) {
      console.log('\n⚠️  WARNING: State file does not contain transaction IDs');
      console.log('This means transaction IDs are being fetched but not saved.');
      console.log('Fix: Update src/lib/state.js line 150 to save ads_txn_id');
    } else {
      console.log('\n✅ State file contains transaction IDs\n');
      console.log('Sample buyers with transaction IDs:');
      buyersWithTxnId.slice(0, 5).forEach(([email, data]) => {
        console.log(`  - ${email}`);
        console.log(`    TXN: ${data.ads_txn_id}`);
        console.log(`    Last uploaded: ${data.last_upload_date}`);
      });
    }

    console.log('\n=== MATCH RATE ANALYSIS ===\n');
    console.log('To calculate match rate:');
    console.log('1. Count uploads from your logs (last successful run)');
    console.log('2. Count conversions in Google Ads for that date');
    console.log('3. Match Rate = (Google Ads conversions / Uploads) × 100');

    console.log('\nFor buyers WITH transaction IDs:');
    console.log('  Expected match rate: 95-100%');
    console.log('\nFor buyers WITHOUT transaction IDs:');
    console.log('  Expected match rate: 40-60% (email-only matching)');

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    console.error(error.stack);
  }
}

verifyTransactionIds().catch(console.error);

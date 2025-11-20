#!/usr/bin/env node
/**
 * Test ALL recent buyers with transaction IDs to see if any work
 */
require('dotenv').config();
const ActiveCampaignClient = require('./src/lib/activecampaign');
const GoogleAdsClient = require('./src/lib/googleAds');

async function testAllRecentTxns() {
  console.log('========================================');
  console.log('Testing All Recent Transaction IDs');
  console.log('========================================\n');

  const ac = new ActiveCampaignClient();
  const buyers = await ac.fetchBuyerContacts(0);

  // Filter to last 48 hours with transaction IDs
  const twoDaysAgo = new Date();
  twoDaysAgo.setHours(twoDaysAgo.getHours() - 48);

  const recentWithTxnId = buyers.filter(b => {
    const buyerDate = new Date(b.date_added);
    const hasValidTxn = b.ads_txn_id &&
                       b.ads_txn_id.toLowerCase() !== 'none' &&
                       b.ads_txn_id !== 'undefined' &&
                       b.ads_txn_id !== 'null' &&
                       b.ads_txn_id.trim() !== '';
    return buyerDate >= twoDaysAgo && hasValidTxn;
  }).sort((a, b) => new Date(b.date_added) - new Date(a.date_added));

  console.log(`Testing ${recentWithTxnId.length} recent buyers with transaction IDs\n`);

  const googleAds = new GoogleAdsClient();
  await googleAds.initialize();

  let successCount = 0;
  let failCount = 0;

  for (const buyer of recentWithTxnId) {
    console.log(`\nTesting: ${buyer.email}`);
    console.log(`  Date: ${buyer.date_added}`);
    console.log(`  Transaction ID: ${buyer.ads_txn_id}`);

    const buyerForAdjustment = {
      email: buyer.email,
      date_added: buyer.date_added,
      ads_txn_id: buyer.ads_txn_id,
      conversion_value: 1.0,
      previous_value: 0,
      gclid: buyer.gclid,
      wbraid: buyer.wbraid,
      gbraid: buyer.gbraid,
    };

    try {
      const result = await googleAds.uploadConversionAdjustment(buyerForAdjustment);

      // Check for partial failure
      if (result.response && result.response.partial_failure_error) {
        console.log(`  ❌ FAILED: ${result.response.partial_failure_error.message}`);
        failCount++;
      } else {
        console.log(`  ✅ SUCCESS`);
        successCount++;
      }
    } catch (error) {
      console.log(`  ❌ ERROR: ${error.message}`);
      failCount++;
    }
  }

  console.log('\n========================================');
  console.log('Summary');
  console.log('========================================');
  console.log(`Total Tested: ${recentWithTxnId.length}`);
  console.log(`Successful: ${successCount}`);
  console.log(`Failed: ${failCount}`);
  console.log(`Success Rate: ${successCount > 0 ? Math.round((successCount / recentWithTxnId.length) * 100) : 0}%`);

  if (successCount === 0) {
    console.log('\n❌ NO TRANSACTION IDs ARE WORKING');
    console.log('\nThis indicates:');
    console.log('1. GTM container may not be deployed yet');
    console.log('2. OR conversions are too recent (not processed yet)');
    console.log('3. OR transaction IDs are still not being sent to Google Ads');
    console.log('\nAction Items:');
    console.log('1. Verify GTM container was imported and published');
    console.log('2. Check GTM Preview mode to confirm transactionId parameter exists');
    console.log('3. Wait 24-48 hours for Google Ads to process conversions');
  } else {
    console.log('\n✅ TRANSACTION IDs ARE WORKING!');
    console.log('GTM is successfully sending transaction IDs to Google Ads');
  }
}

testAllRecentTxns().catch(err => {
  console.error('Fatal error:', err.message);
  process.exit(1);
});

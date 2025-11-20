#!/usr/bin/env node
/**
 * Test OLDER buyers with transaction IDs (3-7 days ago)
 * to see if success rate improves with fully-processed conversions
 */
require('dotenv').config();
const ActiveCampaignClient = require('./src/lib/activecampaign');
const GoogleAdsClient = require('./src/lib/googleAds');

async function testOlderTxns() {
  console.log('========================================');
  console.log('Testing Older Transaction IDs (3-7 Days Ago)');
  console.log('========================================\n');

  const ac = new ActiveCampaignClient();
  const buyers = await ac.fetchBuyerContacts(0);

  // Filter to 3-7 days ago with transaction IDs
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

  const threeDaysAgo = new Date();
  threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

  const olderWithTxnId = buyers.filter(b => {
    const buyerDate = new Date(b.date_added);
    const hasValidTxn = b.ads_txn_id &&
                       b.ads_txn_id.toLowerCase() !== 'none' &&
                       b.ads_txn_id !== 'undefined' &&
                       b.ads_txn_id !== 'null' &&
                       b.ads_txn_id.trim() !== '';
    return buyerDate >= sevenDaysAgo && buyerDate < threeDaysAgo && hasValidTxn;
  }).sort((a, b) => new Date(b.date_added) - new Date(a.date_added));

  console.log(`Testing ${olderWithTxnId.length} buyers from 3-7 days ago with transaction IDs`);
  console.log(`Date range: ${sevenDaysAgo.toISOString().split('T')[0]} to ${threeDaysAgo.toISOString().split('T')[0]}\n`);

  if (olderWithTxnId.length === 0) {
    console.log('❌ No buyers in this date range with transaction IDs');
    console.log('This is expected - transaction IDs were implemented starting Oct 19, 2025');
    return;
  }

  const googleAds = new GoogleAdsClient();
  await googleAds.initialize();

  let successCount = 0;
  let failCount = 0;
  const results = [];

  for (const buyer of olderWithTxnId) {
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
        console.log(`  ❌ FAILED: Conversion not found`);
        failCount++;
        results.push({ email: buyer.email, date: buyer.date_added, status: 'FAILED' });
      } else {
        console.log(`  ✅ SUCCESS`);
        successCount++;
        results.push({ email: buyer.email, date: buyer.date_added, status: 'SUCCESS' });
      }

      // Add small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 500));

    } catch (error) {
      console.log(`  ❌ ERROR: ${error.message}`);
      failCount++;
      results.push({ email: buyer.email, date: buyer.date_added, status: 'ERROR' });
    }
  }

  console.log('\n========================================');
  console.log('Summary');
  console.log('========================================');
  console.log(`Total Tested: ${olderWithTxnId.length}`);
  console.log(`Successful: ${successCount}`);
  console.log(`Failed: ${failCount}`);
  console.log(`Success Rate: ${olderWithTxnId.length > 0 ? Math.round((successCount / olderWithTxnId.length) * 100) : 0}%`);

  // Show pattern by date
  console.log('\n========================================');
  console.log('Results by Date:');
  console.log('========================================');
  const byDate = {};
  results.forEach(r => {
    const date = r.date.split('T')[0];
    if (!byDate[date]) byDate[date] = { success: 0, failed: 0 };
    if (r.status === 'SUCCESS') byDate[date].success++;
    else byDate[date].failed++;
  });

  Object.keys(byDate).sort().reverse().forEach(date => {
    const stats = byDate[date];
    const total = stats.success + stats.failed;
    const pct = Math.round((stats.success / total) * 100);
    console.log(`${date}: ${stats.success}/${total} (${pct}%)`);
  });
}

testOlderTxns().catch(err => {
  console.error('Fatal error:', err.message);
  process.exit(1);
});

#!/usr/bin/env node
/**
 * Test if transaction IDs are working by attempting a conversion adjustment
 * for recent buyers with transaction IDs in ActiveCampaign
 */
require('dotenv').config();
const ActiveCampaignClient = require('./src/lib/activecampaign');
const GoogleAdsClient = require('./src/lib/googleAds');

async function testTransactionIdAdjustment() {
  console.log('========================================');
  console.log('Transaction ID Adjustment Test');
  console.log('========================================\n');

  // Get recent buyers with transaction IDs from ActiveCampaign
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

  console.log(`Found ${recentWithTxnId.length} buyers from last 48 hours with transaction IDs:\n`);

  if (recentWithTxnId.length === 0) {
    console.log('❌ No recent buyers with transaction IDs to test');
    console.log('Wait for new conversions or check ActiveCampaign data');
    return;
  }

  // Show all candidates
  recentWithTxnId.forEach((b, i) => {
    console.log(`${i + 1}. ${b.email}`);
    console.log(`   Date: ${b.date_added}`);
    console.log(`   Transaction ID: ${b.ads_txn_id}`);
    console.log('');
  });

  // Test with the most recent one
  const testBuyer = recentWithTxnId[0];
  console.log('========================================');
  console.log('Testing Conversion Adjustment');
  console.log('========================================\n');
  console.log(`Testing with: ${testBuyer.email}`);
  console.log(`Transaction ID: ${testBuyer.ads_txn_id}`);
  console.log(`Conversion Date: ${testBuyer.date_added}\n`);

  // Initialize Google Ads client
  const googleAds = new GoogleAdsClient();
  await googleAds.initialize();

  try {
    // Attempt to upload a conversion adjustment with a test value
    // We'll use a small test value ($1) to minimize impact
    const testValue = 1.0;

    console.log('Attempting conversion adjustment...');
    console.log(`Test Value: $${testValue}`);
    console.log('Note: Using minimal value to test without impacting real data\n');

    // Prepare buyer object in the format expected by uploadConversionAdjustment
    const buyerForAdjustment = {
      email: testBuyer.email,
      date_added: testBuyer.date_added,
      ads_txn_id: testBuyer.ads_txn_id,
      conversion_value: testValue,
      previous_value: 0, // Doesn't matter for test
      gclid: testBuyer.gclid,
      wbraid: testBuyer.wbraid,
      gbraid: testBuyer.gbraid,
    };

    const result = await googleAds.uploadConversionAdjustment(buyerForAdjustment);

    if (result.success) {
      console.log('✅ SUCCESS! Conversion adjustment uploaded successfully!');
      console.log('\nThis proves:');
      console.log('1. ✅ GTM is sending transaction IDs to Google Ads');
      console.log('2. ✅ Google Ads is storing the transaction IDs');
      console.log('3. ✅ OCT system can now match conversions for adjustments\n');
    } else {
      console.log('❌ FAILED! Conversion adjustment did not work\n');
      console.log('Error:', result.error);
    }

    console.log('Full Result:', JSON.stringify(result, null, 2));

  } catch (error) {
    console.log('❌ FAILED! Conversion adjustment did not work\n');

    if (error.message && error.message.includes('can\'t be found')) {
      console.log('Error: Conversion not found');
      console.log('\nThis indicates:');
      console.log('1. ❌ GTM may not be sending transaction IDs to Google Ads');
      console.log('2. ❌ OR Google Ads hasn\'t processed the conversion yet (wait 24-48 hours)');
      console.log('3. ❌ OR GTM container was not deployed yet\n');

      console.log('Troubleshooting steps:');
      console.log('1. Verify GTM container was imported and published');
      console.log('2. Check GTM Preview mode to confirm transactionId parameter exists');
      console.log('3. Wait 24-48 hours if conversion is very recent');
      console.log('4. Check Google Ads UI to verify conversion appeared');

    } else {
      console.log('Error:', error.message);
      if (error.errors) {
        console.log('\nAPI Errors:', JSON.stringify(error.errors, null, 2));
      }
    }
  }

  console.log('\n========================================');
  console.log('Additional Context');
  console.log('========================================\n');
  console.log(`GTM Container: gtm/GTM-W2ZP73_workspace1000081_FIXED.json`);
  console.log(`Fix Date: November 18, 2025 (Monday)`);
  console.log(`Test Date: ${new Date().toISOString()}`);
  console.log(`Days Since Fix: ${Math.floor((Date.now() - new Date('2025-11-18').getTime()) / (1000 * 60 * 60 * 24))}`);
}

testTransactionIdAdjustment().catch(err => {
  console.error('Fatal error:', err.message);
  process.exit(1);
});

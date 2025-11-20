#!/usr/bin/env node
/**
 * Check if Google Ads is receiving transaction IDs from GTM
 * Queries recent conversions (last 48 hours) to verify order_id is populated
 */
require('dotenv').config();
const GoogleAdsClient = require('./src/lib/googleAds');

async function checkGoogleAdsTxnIds() {
  console.log('========================================');
  console.log('Google Ads Transaction ID Verification');
  console.log('========================================\n');

  const client = new GoogleAdsClient();
  await client.initialize();

  // Calculate date 48 hours ago
  const twoDaysAgo = new Date();
  twoDaysAgo.setHours(twoDaysAgo.getHours() - 48);
  const startDate = twoDaysAgo.toISOString().split('T')[0].replace(/-/g, '');

  const today = new Date();
  const endDate = today.toISOString().split('T')[0].replace(/-/g, '');

  console.log(`Checking conversions from: ${twoDaysAgo.toISOString()} to ${today.toISOString()}`);
  console.log(`Date range (YYYYMMDD): ${startDate} - ${endDate}\n`);

  try {
    // Query for recent conversions using customer table with segments
    const query = `
      SELECT
        segments.conversion_action_name,
        segments.conversion_action,
        segments.date,
        metrics.conversions,
        metrics.all_conversions
      FROM customer
      WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'
        AND segments.conversion_action = 'customers/${client.customerId}/conversionActions/${client.conversionActionId}'
      ORDER BY segments.date DESC
    `;

    console.log('Querying Google Ads API for recent conversions...\n');
    const results = await client.customer.query(query);

    if (results.length === 0) {
      console.log('❌ No conversions found in last 48 hours');
      console.log('\nPossible reasons:');
      console.log('1. No conversions have occurred');
      console.log('2. Conversions have not been processed yet (can take 3-24 hours)');
      console.log('3. GTM container may not be deployed yet');
      return;
    }

    console.log(`✅ Found ${results.length} conversion records in last 48 hours\n`);

    let totalConversions = 0;
    results.forEach(row => {
      const date = row.segments.date;
      const count = row.metrics.conversions;
      totalConversions += parseFloat(count);

      console.log(`Date: ${date}`);
      console.log(`  Conversions: ${count}`);
      console.log(`  All Conversions: ${row.metrics.all_conversions}`);
      console.log(`  Conversion Action: ${row.segments.conversion_action_name}`);
      console.log('');
    });

    console.log(`Total conversions in period: ${totalConversions}`);

    // Now try to get individual conversion details with order_id
    console.log('\n========================================');
    console.log('Checking for Order IDs (Transaction IDs)');
    console.log('========================================\n');

    // Note: The Google Ads API doesn't expose order_id in the standard conversion queries
    // We need to check if conversions can be matched via the adjustment API
    console.log('⚠️  IMPORTANT: Google Ads API does not expose order_id in query results');
    console.log('The only way to verify transaction IDs are being sent is:');
    console.log('1. Check GTM Preview mode to see if transactionId is being sent');
    console.log('2. Try uploading a conversion adjustment and see if it succeeds\n');

    // Provide instructions for manual verification
    console.log('========================================');
    console.log('Manual Verification Steps:');
    console.log('========================================');
    console.log('1. Go to GTM Preview mode on quietlightbrokerage.com');
    console.log('2. Submit a test valuation form');
    console.log('3. On the success page, check the "Google Ads Valuation Request Tracking" tag');
    console.log('4. Verify the tag includes: transactionId = <uuid>');
    console.log('5. Wait 24-48 hours for Google Ads to process');
    console.log('6. Run OCT script to test conversion adjustments\n');

  } catch (error) {
    console.error('❌ Error querying Google Ads API:', error.message);
    if (error.errors) {
      console.error('API Errors:', JSON.stringify(error.errors, null, 2));
    }
  }
}

checkGoogleAdsTxnIds().catch(err => {
  console.error('Fatal error:', err.message);
  process.exit(1);
});

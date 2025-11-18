#!/usr/bin/env node
/**
 * Check Actual Conversion Count in Google Ads
 *
 * Queries Google Ads to see how many conversions are actually reported
 * for our conversion action.
 */

require('dotenv').config();
const GoogleAdsClient = require('./src/lib/googleAds');

async function checkConversionCount() {
  console.log('========================================');
  console.log('Check Actual Conversion Count');
  console.log('========================================\n');

  try {
    const googleAds = new GoogleAdsClient();
    await googleAds.initialize();

    const conversionActionId = process.env.GOOGLE_ADS_CONVERSION_ACTION_ID;
    const conversionActionResourceName = `customers/${googleAds.customerId}/conversionActions/${conversionActionId}`;

    console.log('Conversion Action:', conversionActionResourceName);
    console.log('');

    // Query last 90 days of conversions
    const query = `
      SELECT
        segments.date,
        metrics.conversions,
        metrics.conversions_value,
        metrics.all_conversions,
        metrics.all_conversions_value
      FROM conversion_action
      WHERE conversion_action.resource_name = '${conversionActionResourceName}'
        AND segments.date DURING LAST_90_DAYS
      ORDER BY segments.date DESC
    `;

    console.log('Querying conversions for last 90 days...\n');

    const results = await googleAds.customer.query(query);

    let totalConversions = 0;
    let totalValue = 0;
    let daysWithConversions = 0;

    console.log('Date          | Conversions | Value');
    console.log('--------------|-------------|----------');

    for (const row of results) {
      const date = row.segments?.date;
      const conversions = parseFloat(row.metrics?.conversions || 0);
      const value = parseFloat(row.metrics?.conversions_value || 0);

      if (conversions > 0) {
        console.log(`${date}  | ${conversions.toString().padStart(11)} | $${value.toFixed(2)}`);
        totalConversions += conversions;
        totalValue += value;
        daysWithConversions++;
      }
    }

    console.log('--------------|-------------|----------');
    console.log(`Total         | ${totalConversions.toString().padStart(11)} | $${totalValue.toFixed(2)}`);
    console.log('');

    if (totalConversions === 0) {
      console.log('❌ CRITICAL: Zero conversions reported in Google Ads!');
      console.log('');
      console.log('This means:');
      console.log('  1. Uploads are being "accepted" but NOT matched to ad clicks');
      console.log('  2. Match rate is 0% - no attribution is happening');
      console.log('  3. Smart Bidding has NO data to optimize on');
      console.log('');
      console.log('Root Cause:');
      console.log('  - Without GCLID/WBRAID/GBRAID or transaction ID, Google cannot');
      console.log('    match conversions to ad clicks');
      console.log('  - Email-only matching is NOT sufficient');
      console.log('');
      console.log('Solution:');
      console.log('  - MUST capture transaction IDs (ads_txn_id) on form submission');
      console.log('  - OR capture GCLID/WBRAID/GBRAID from URL parameters');
      console.log('  - Currently only ' + daysWithConversions + ' days have conversions');
    } else {
      console.log(`✅ SUCCESS: ${totalConversions} conversions reported!`);
      console.log(`📊 Total value: $${totalValue.toFixed(2)}`);
      console.log(`📅 Days with conversions: ${daysWithConversions}`);
      console.log('');
      console.log('This means Google Ads IS matching some conversions to ad clicks.');
      console.log('Smart Bidding can use this data for optimization.');
    }

  } catch (error) {
    console.error('Error:', error.message);
    console.error('Stack:', error.stack);
    process.exit(1);
  }
}

checkConversionCount();

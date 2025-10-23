#!/usr/bin/env node
require('dotenv').config();
const GoogleAdsClient = require('./src/lib/googleAds');

async function queryConversions() {
  console.log('\n=== Querying Google Ads for Recorded Conversions ===\n');

  try {
    const googleAdsClient = new GoogleAdsClient();
    await googleAdsClient.initialize();

    const conversionActionId = process.env.GOOGLE_ADS_CONVERSION_ACTION_ID;
    console.log(`Conversion Action ID: ${conversionActionId}\n`);

    // Query last 90 days
    const today = new Date();
    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
    const startDate = ninetyDaysAgo.toISOString().split('T')[0];
    const endDate = today.toISOString().split('T')[0];

    console.log(`Querying conversions from ${startDate} to ${endDate}...\n`);

    const query = `
      SELECT
        segments.date,
        segments.conversion_action,
        segments.conversion_action_name,
        metrics.conversions,
        metrics.all_conversions,
        metrics.conversions_value
      FROM customer
      WHERE segments.conversion_action = 'customers/${googleAdsClient.customerId}/conversionActions/${conversionActionId}'
        AND segments.date BETWEEN '${startDate}' AND '${endDate}'
      ORDER BY segments.date DESC
    `;

    const results = await googleAdsClient.customer.query(query);

    if (!results || results.length === 0) {
      console.log('❌ No conversion data found in last 90 days\n');
      console.log('This could mean:');
      console.log('  1. No conversions have been uploaded yet');
      console.log('  2. Conversions were uploaded but 0% matched (missing GCLID)');
      console.log('  3. Processing delay (wait 24-48 hours after upload)\n');
      return;
    }

    console.log('📊 Conversion Data (Last 90 Days):\n');
    console.log('─────────────────────────────────────────────────');
    console.log('Date       | Conversions | All Conv | Value');
    console.log('─────────────────────────────────────────────────');

    let totalConversions = 0;
    let totalValue = 0;
    let daysWithConversions = 0;

    for (const row of results) {
      const date = row.segments?.date || 'unknown';
      const conversions = row.metrics?.conversions || 0;
      const allConversions = row.metrics?.all_conversions || 0;
      const value = row.metrics?.conversions_value || 0;

      if (conversions > 0 || allConversions > 0) {
        console.log(`${date} | ${conversions.toString().padEnd(11)} | ${allConversions.toString().padEnd(8)} | $${value.toFixed(2)}`);
        totalConversions += conversions;
        totalValue += value;
        daysWithConversions++;
      }
    }

    console.log('─────────────────────────────────────────────────');
    console.log(`Total      | ${totalConversions.toString().padEnd(11)} | -        | $${totalValue.toFixed(2)}`);
    console.log('─────────────────────────────────────────────────\n');

    if (totalConversions > 0) {
      console.log(`✅ SUCCESS: Google Ads has recorded ${totalConversions} conversions`);
      console.log(`   Total value: $${totalValue.toFixed(2)}`);
      console.log(`   Days with activity: ${daysWithConversions}\n`);
      console.log('This is GOOD NEWS - your conversions are being matched and recorded!\n');
    } else {
      console.log('⚠️  WARNING: 0 conversions recorded in Google Ads reporting\n');
      console.log('This indicates a match rate problem - conversions uploaded but not matched.\n');
    }

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    console.error('Full error:', error);
  }
}

queryConversions();

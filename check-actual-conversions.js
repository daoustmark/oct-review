#!/usr/bin/env node
require('dotenv').config();
const GoogleAdsClient = require('./src/lib/googleAds');
const logger = require('./src/lib/logger');

/**
 * Check if buy_form has EVER had any conversions in the last 90 days
 */
async function checkActualConversions() {
  console.log('\n=== Checking Actual Conversions in Reporting ===\n');

  try {
    const googleAdsClient = new GoogleAdsClient();
    await googleAdsClient.initialize();

    const conversionActionId = '7314050154'; // buy_form

    console.log(`Checking buy_form (${conversionActionId}) for actual conversions...\n`);

    // Query last 90 days of conversions
    const query = `
      SELECT
        segments.date,
        metrics.conversions,
        metrics.all_conversions,
        metrics.conversions_value,
        metrics.conversions_from_interactions_rate
      FROM conversion_action
      WHERE conversion_action.id = ${conversionActionId}
        AND segments.date >= '2025-07-14'
      ORDER BY segments.date DESC
    `;

    const results = await googleAdsClient.customer.query(query);

    if (results.length === 0) {
      console.log('❌ No conversion data found in last 90 days\n');
      console.log('This means:');
      console.log('  - Either no conversions have been uploaded');
      console.log('  - OR uploads succeeded but ZERO matched to ad clicks\n');
      console.log('Most likely: Match rate is 0% due to missing GCLID/UPD\n');
      return;
    }

    console.log('Conversion Data (Last 90 Days):\n');
    console.log('─────────────────────────────────────────────────────');
    console.log('Date       | Conversions | Value    | From Interactions');
    console.log('─────────────────────────────────────────────────────');

    let totalConversions = 0;
    let totalValue = 0;

    results.forEach(row => {
      const date = row.segments.date;
      const conversions = row.metrics.conversions || 0;
      const value = row.metrics.conversions_value || 0;
      const rate = row.metrics.conversions_from_interactions_rate || 0;

      if (conversions > 0) {
        console.log(`${date} | ${conversions.toString().padEnd(11)} | $${value.toFixed(2).padEnd(7)} | ${(rate * 100).toFixed(1)}%`);
        totalConversions += conversions;
        totalValue += value;
      }
    });

    console.log('─────────────────────────────────────────────────────');
    console.log(`Total      | ${totalConversions.toString().padEnd(11)} | $${totalValue.toFixed(2).padEnd(7)} |`);
    console.log('─────────────────────────────────────────────────────\n');

    if (totalConversions > 0) {
      console.log(`✅ Found ${totalConversions} matched conversions in reporting\n`);
      console.log('This is good news - the conversion action CAN receive and report conversions.\n');
    } else {
      console.log('⚠️  Conversion action exists but has ZERO conversions in 90 days\n');
      console.log('This strongly suggests:');
      console.log('  1. No uploads have been made yet');
      console.log('  2. OR uploads succeeded but 0% match rate (missing GCLID/UPD)\n');
    }

    // Also check if ANY conversion happened on specific dates
    console.log('\n📅 Checking specific recent dates:\n');

    const recentDates = [
      '2025-10-12',  // Today (when we uploaded 10 conversions)
      '2025-10-11',  // Yesterday (original 647 upload?)
      '2025-10-10',
      '2025-10-09',
      '2025-10-08'
    ];

    for (const date of recentDates) {
      const dateQuery = `
        SELECT
          segments.date,
          metrics.conversions,
          metrics.conversions_value
        FROM conversion_action
        WHERE conversion_action.id = ${conversionActionId}
          AND segments.date = '${date}'
      `;

      const dateResults = await googleAdsClient.customer.query(dateQuery);

      if (dateResults.length > 0 && dateResults[0].metrics.conversions > 0) {
        console.log(`  ${date}: ${dateResults[0].metrics.conversions} conversions ($${dateResults[0].metrics.conversions_value || 0})`);
      } else {
        console.log(`  ${date}: 0 conversions`);
      }
    }

    console.log('\n─────────────────────────────────────────────────────\n');

    console.log('💡 Key Insight:\n');
    console.log('If you see 0 conversions on dates when you uploaded,');
    console.log('that proves match rate is 0% due to missing signals.\n');

    console.log('What to check in Google Ads UI:');
    console.log('1. Go to: Conversions → buy_form → Conversion details');
    console.log('2. Check date range: Last 90 days');
    console.log('3. Look at conversion graph');
    console.log('4. If flat at zero → match rate problem\n');

  } catch (error) {
    logger.error('Failed to check conversions', {
      error: error.message,
      stack: error.stack
    });
    console.error('\n❌ Error:', error.message);
  }
}

checkActualConversions();

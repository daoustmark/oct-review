#!/usr/bin/env node
/**
 * Check Transaction ID Match Rate in Google Ads
 *
 * This script verifies if transaction ID (order_id) uploads are getting matched
 * in Google Ads, or if GCLID is required for positive matches.
 *
 * Analysis:
 * 1. Fetch buyers from state.json with transaction IDs
 * 2. Query Google Ads for conversions in the same period
 * 3. Compare uploaded transaction IDs vs. matched conversions
 * 4. Determine if transaction ID alone is sufficient for matching
 */

require('dotenv').config();
const StateManager = require('./src/lib/state');
const GoogleAdsClient = require('./src/lib/googleAds');
const logger = require('./src/lib/logger');

async function analyzeTransactionIdMatches() {
  console.log('\n========================================');
  console.log('Transaction ID Match Rate Analysis');
  console.log('========================================\n');

  try {
    // Step 1: Load state file to see what we uploaded
    const stateManager = new StateManager();
    await stateManager.load();

    const state = stateManager.state;
    const buyers = Object.entries(state.buyers).map(([email, data]) => ({
      email,
      ...data
    }));

    console.log(`Total buyers in state: ${buyers.length}`);

    // Filter buyers with transaction IDs
    const buyersWithTxnId = buyers.filter(b =>
      b.ads_txn_id &&
      b.ads_txn_id.toLowerCase() !== 'none' &&
      b.ads_txn_id.trim() !== ''
    );

    const buyersWithGclid = buyers.filter(b => b.gclid);
    const buyersWithTxnIdOnly = buyersWithTxnId.filter(b => !b.gclid && !b.wbraid && !b.gbraid);
    const buyersWithBothTxnIdAndGclid = buyersWithTxnId.filter(b => b.gclid);

    console.log(`\nTransaction ID Coverage:`);
    console.log(`  Buyers with transaction ID: ${buyersWithTxnId.length}`);
    console.log(`  Buyers with GCLID: ${buyersWithGclid.length}`);
    console.log(`  Buyers with txn_id ONLY (no click IDs): ${buyersWithTxnIdOnly.length}`);
    console.log(`  Buyers with BOTH txn_id AND gclid: ${buyersWithBothTxnIdAndGclid.length}`);

    if (buyersWithTxnId.length === 0) {
      console.log('\n⚠️  No buyers with transaction IDs found in state.');
      console.log('Transaction ID tracking may not be implemented yet.\n');
      return;
    }

    // Show sample transaction IDs
    console.log(`\nSample transaction IDs (first 5):`);
    buyersWithTxnId.slice(0, 5).forEach(b => {
      console.log(`  ${b.email}: ${b.ads_txn_id} (gclid: ${b.gclid || 'none'})`);
    });

    // Step 2: Query Google Ads for actual conversions
    console.log('\n========================================');
    console.log('Querying Google Ads for conversions...');
    console.log('========================================\n');

    const googleAds = new GoogleAdsClient();
    await googleAds.initialize();

    // Get conversion action ID
    const conversionActionId = process.env.GOOGLE_ADS_CONVERSION_ACTION_ID;
    if (!conversionActionId) {
      console.log('⚠️  GOOGLE_ADS_CONVERSION_ACTION_ID not set in .env');
      console.log('Attempting to resolve "PPC Buyer Lead Signup (GTM)"...\n');

      const actions = await googleAds.listConversionActions();
      const target = actions.find(a => a.name === 'PPC Buyer Lead Signup (GTM)');

      if (!target) {
        console.log('❌ Could not find conversion action. Please set GOOGLE_ADS_CONVERSION_ACTION_ID in .env\n');
        return;
      }

      console.log(`✅ Found conversion action: ${target.id}\n`);
    }

    // Query for conversions in the last 90 days
    const query = `
      SELECT
        conversion_action.id,
        conversion_action.name,
        segments.conversion_action_name,
        segments.date,
        segments.external_conversion_source,
        metrics.conversions,
        metrics.all_conversions
      FROM conversion_action
      WHERE conversion_action.id = ${conversionActionId || googleAds.conversionActionId}
        AND segments.date >= '${getPastDate(90)}'
      ORDER BY segments.date DESC
    `;

    let totalConversions = 0;
    let totalAllConversions = 0;

    try {
      const results = await googleAds.customer.query(query);

      for (const row of results) {
        const date = row.segments.date;
        const conversions = parseFloat(row.metrics.conversions || 0);
        const allConversions = parseFloat(row.metrics.all_conversions || 0);

        if (conversions > 0) {
          console.log(`${date}: ${conversions} conversions (all: ${allConversions})`);
          totalConversions += conversions;
          totalAllConversions += allConversions;
        }
      }

      console.log(`\nTotal conversions reported by Google Ads: ${totalConversions}`);
      console.log(`Total all_conversions (includes view-through): ${totalAllConversions}`);

    } catch (error) {
      console.log('❌ Error querying conversions:', error.message);
      console.log('This may be a permissions issue or invalid query.\n');
    }

    // Step 3: Calculate match rates
    console.log('\n========================================');
    console.log('Match Rate Analysis');
    console.log('========================================\n');

    const uploadedCount = buyers.length;
    const matchedCount = totalConversions;
    const matchRate = uploadedCount > 0 ? ((matchedCount / uploadedCount) * 100).toFixed(2) : 0;

    console.log(`Uploaded conversions (from state): ${uploadedCount}`);
    console.log(`Matched conversions (from Google Ads): ${matchedCount}`);
    console.log(`Match rate: ${matchRate}%\n`);

    // Interpretation
    console.log('Interpretation:');
    if (matchRate >= 80) {
      console.log('✅ Excellent match rate (80-100%)');
      console.log('   Transaction IDs are working well for matching.\n');
    } else if (matchRate >= 40) {
      console.log('⚠️  Moderate match rate (40-79%)');
      console.log('   Some matches are occurring, but not optimal.');
      console.log('   This is typical of email-only matching.\n');
    } else if (matchRate >= 1) {
      console.log('❌ Poor match rate (1-39%)');
      console.log('   Very few matches. Transaction IDs may not be working.\n');
    } else {
      console.log('❌ Critical: 0% match rate');
      console.log('   No conversions are being matched.\n');
    }

    // Analysis based on what identifiers we have
    console.log('Identifier Analysis:');
    if (buyersWithTxnIdOnly.length > 0) {
      console.log(`\n📊 ${buyersWithTxnIdOnly.length} buyers have transaction ID ONLY (no GCLID/WBRAID/GBRAID)`);
      console.log('   If match rate is low, this suggests transaction ID alone is insufficient.');
      console.log('   You may need GCLID for proper matching.\n');
    }

    if (buyersWithBothTxnIdAndGclid.length > 0) {
      console.log(`📊 ${buyersWithBothTxnIdAndGclid.length} buyers have BOTH transaction ID AND GCLID`);
      console.log('   These should have the best match rates.\n');
    }

    if (buyersWithGclid.length === 0) {
      console.log('⚠️  WARNING: No buyers have GCLID');
      console.log('   GCLID is typically required for strong matching (80-100%).');
      console.log('   Transaction ID alone may not be sufficient.\n');
    }

    // Recommendations
    console.log('\n========================================');
    console.log('Recommendations');
    console.log('========================================\n');

    if (matchRate < 40) {
      console.log('1. GCLID is likely required for proper matching');
      console.log('   - Transaction ID alone appears insufficient');
      console.log('   - Implement GCLID capture on the buy form');
      console.log('   - Use Google Tag Manager Conversion Linker tag\n');

      console.log('2. Verify transaction IDs are being uploaded correctly');
      console.log('   - Check Google Ads UI for conversion details');
      console.log('   - Verify transaction IDs appear in conversion data\n');

      console.log('3. Check conversion action settings');
      console.log('   - Ensure action accepts API uploads (UPLOAD_CLICKS type)');
      console.log('   - Verify attribution window (default: 90 days)\n');
    } else {
      console.log('✅ Match rate suggests transaction IDs are helping with matching');
      console.log('   Continue monitoring match rates over time.\n');
    }

  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
  }
}

/**
 * Get date N days in the past in YYYY-MM-DD format
 */
function getPastDate(daysAgo) {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return date.toISOString().split('T')[0];
}

// Run the analysis
analyzeTransactionIdMatches();

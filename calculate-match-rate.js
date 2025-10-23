#!/usr/bin/env node
require('dotenv').config();
const GoogleAdsClient = require('./src/lib/googleAds');
const StateManager = require('./src/lib/state');
const logger = require('./src/lib/logger');

/**
 * Calculate match rate by comparing:
 * - Conversions uploaded via API (from state file)
 * - Conversions that actually show in Google Ads reporting
 */
async function calculateMatchRate() {
  console.log('\n=== Match Rate Calculator ===\n');

  try {
    // Step 1: Get upload count from state file
    const stateManager = new StateManager();
    await stateManager.load();
    const stats = stateManager.getStats();

    const uploadedCount = stats.total_buyers;
    const lastUploadDate = stats.last_run ? new Date(stats.last_run).toISOString().split('T')[0] : null;

    console.log('📤 Uploads (from state file):\n');
    console.log(`  Total conversions uploaded: ${uploadedCount}`);
    console.log(`  Last upload: ${lastUploadDate || 'Unknown'}\n`);

    // Step 2: Get actual conversions from Google Ads reporting
    const googleAdsClient = new GoogleAdsClient();
    await googleAdsClient.initialize();

    const conversionActionId = process.env.GOOGLE_ADS_CONVERSION_ACTION_ID;

    console.log('📊 Checking Google Ads reporting...\n');

    // Query last 90 days
    const query = `
      SELECT
        metrics.conversions,
        metrics.conversions_value
      FROM conversion_action
      WHERE conversion_action.id = ${conversionActionId}
        AND segments.date >= '2025-07-14'
    `;

    const results = await googleAdsClient.customer.query(query);

    let reportedCount = 0;
    let reportedValue = 0;

    results.forEach(row => {
      reportedCount += row.metrics?.conversions || 0;
      reportedValue += row.metrics?.conversions_value || 0;
    });

    console.log('📈 Google Ads Reporting (last 90 days):\n');
    console.log(`  Conversions in reporting: ${reportedCount}`);
    console.log(`  Total value: $${reportedValue.toFixed(2)}\n`);

    // Step 3: Calculate match rate
    console.log('─────────────────────────────────────────\n');

    if (uploadedCount === 0) {
      console.log('⚠️  No conversions uploaded yet.\n');
      console.log('Next steps:');
      console.log('1. Run: DRY_RUN=false node src/index.js');
      console.log('2. Wait 24-48 hours');
      console.log('3. Run this script again\n');
      return;
    }

    const matchRate = uploadedCount > 0 ? (reportedCount / uploadedCount) * 100 : 0;

    console.log('🎯 Match Rate Calculation:\n');
    console.log(`  Uploaded: ${uploadedCount} conversions`);
    console.log(`  Reported: ${reportedCount} conversions`);
    console.log(`  Match Rate: ${matchRate.toFixed(1)}%\n`);

    // Interpret results
    console.log('─────────────────────────────────────────\n');

    if (matchRate >= 80) {
      console.log('✅ EXCELLENT (80%+)\n');
      console.log('Your match rate is very good. This indicates:');
      console.log('  - GCLIDs are being captured and uploaded');
      console.log('  - OR User-Provided Data is working well');
      console.log('  - Attribution is reliable\n');
    } else if (matchRate >= 40) {
      console.log('⚠️  MODERATE (40-79%)\n');
      console.log('Your match rate is okay but could be improved:');
      console.log('  - Some conversions are matching (UPD might be working)');
      console.log('  - But missing GCLID is hurting match rate');
      console.log('  → Add GCLID capture to improve to 80%+\n');
    } else if (matchRate >= 1) {
      console.log('❌ POOR (<40%)\n');
      console.log('Your match rate is very low. This indicates:');
      console.log('  - Most conversions uploaded are NOT matching');
      console.log('  - Missing both GCLID and effective UPD');
      console.log('  → Urgent: Implement GCLID capture + UPD\n');
    } else {
      console.log('🚨 CRITICAL (0%)\n');
      console.log('ZERO conversions are matching. This means:');
      console.log('  - No GCLID capture');
      console.log('  - No User-Provided Data at form submission');
      console.log('  - Possibly email normalization mismatch');
      console.log('  - Possibly wrong conversion action ID\n');
      console.log('Immediate actions:');
      console.log('  1. Verify conversion action ID is correct');
      console.log('  2. Add GCLID capture to form');
      console.log('  3. Implement UPD at form submission');
      console.log('  4. Test with ONE deterministic conversion\n');
    }

    // Additional diagnostics
    console.log('─────────────────────────────────────────\n');
    console.log('📋 Diagnostic Info:\n');

    // Check if any conversions have GCLID
    const buyersWithGclid = Object.values(stateManager.state.buyers).filter(b => b.gclid).length;
    const gclidRate = uploadedCount > 0 ? (buyersWithGclid / uploadedCount) * 100 : 0;

    console.log(`  Buyers with GCLID: ${buyersWithGclid} (${gclidRate.toFixed(1)}%)`);
    console.log(`  Buyers email-only: ${uploadedCount - buyersWithGclid} (${(100 - gclidRate).toFixed(1)}%)\n`);

    if (gclidRate === 0) {
      console.log('⚠️  Warning: 0% of uploads have GCLID');
      console.log('  → This is likely why match rate is low');
      console.log('  → Add GCLID capture to your form immediately\n');
    } else if (gclidRate < 50) {
      console.log('⚠️  Warning: Low GCLID capture rate');
      console.log('  → Only capturing GCLID for ' + gclidRate.toFixed(1) + '% of conversions');
      console.log('  → Check if GCLID capture is working correctly\n');
    }

    // Check recent activity
    if (lastUploadDate) {
      const daysSinceUpload = Math.floor((Date.now() - new Date(lastUploadDate).getTime()) / (1000 * 60 * 60 * 24));

      console.log(`  Days since last upload: ${daysSinceUpload}\n`);

      if (daysSinceUpload < 1 && reportedCount === 0) {
        console.log('ℹ️  Note: Last upload was less than 24 hours ago');
        console.log('  → Wait 24-48 hours for conversions to process');
        console.log('  → Then run this script again\n');
      } else if (daysSinceUpload >= 2 && reportedCount === 0) {
        console.log('🚨 Alert: Upload was ' + daysSinceUpload + ' days ago but 0 conversions in reporting');
        console.log('  → This confirms a match rate problem, not a processing delay');
        console.log('  → Take immediate action to fix matching signals\n');
      }
    }

    console.log('─────────────────────────────────────────\n');

    // Recommendations
    console.log('📝 Next Steps:\n');

    if (matchRate === 0) {
      console.log('Priority 1: Fix matching signals');
      console.log('  1. Add GCLID capture to buy form');
      console.log('  2. Implement User-Provided Data (UPD)');
      console.log('  3. Test with one deterministic conversion\n');

      console.log('Priority 2: Verify configuration');
      console.log('  4. Check email normalization is identical');
      console.log('  5. Verify conversion action ID is correct');
      console.log('  6. Check date ranges in Google Ads UI\n');
    } else if (matchRate < 40) {
      console.log('Priority 1: Improve GCLID capture');
      console.log('  1. Add GCLID hidden field to form');
      console.log('  2. Verify GCLID is being stored in ActiveCampaign');
      console.log('  3. Re-upload conversions with GCLIDs\n');

      console.log('Priority 2: Enhance UPD');
      console.log('  4. Implement gtag user_data at form submit');
      console.log('  5. Fire conversion event on form submit\n');
    } else if (matchRate < 80) {
      console.log('Optimization: Get to 80%+');
      console.log('  1. Increase GCLID capture rate');
      console.log('  2. Ensure UPD is firing on all form submissions');
      console.log('  3. Check for email normalization edge cases\n');
    } else {
      console.log('Maintenance: Monitor regularly');
      console.log('  1. Run this script weekly');
      console.log('  2. Watch for match rate degradation');
      console.log('  3. Investigate if match rate drops below 80%\n');
    }

    console.log('─────────────────────────────────────────\n');

    console.log('💡 Understanding Match Rate:\n');
    console.log('Match rate = (Reported ÷ Uploaded) × 100');
    console.log('  - 80-100%: Excellent (GCLID working)');
    console.log('  - 40-79%: Moderate (UPD working, need GCLID)');
    console.log('  - 1-39%: Poor (weak signals)');
    console.log('  - 0%: Critical (no matching signals)\n');

    console.log('⚠️  Important: Google does NOT provide match rate directly.');
    console.log('This calculation is an estimate based on state file vs. reporting.\n');

  } catch (error) {
    logger.error('Failed to calculate match rate', {
      error: error.message,
      stack: error.stack
    });
    console.error('\n❌ Error:', error.message);
  }
}

calculateMatchRate();

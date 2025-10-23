#!/usr/bin/env node
require('dotenv').config();
const GoogleAdsClient = require('./src/lib/googleAds');
const logger = require('./src/lib/logger');

/**
 * Diagnostic script to check conversion action configuration
 * This helps identify why conversions aren't showing in Google Ads
 */
async function diagnoseConversionAction() {
  console.log('\n=== Google Ads Conversion Action Diagnostic ===\n');

  try {
    const googleAdsClient = new GoogleAdsClient();
    await googleAdsClient.initialize();

    const conversionActionId = process.env.GOOGLE_ADS_CONVERSION_ACTION_ID;
    const customerId = process.env.GOOGLE_ADS_CUSTOMER_ID;

    if (!conversionActionId) {
      console.error('❌ GOOGLE_ADS_CONVERSION_ACTION_ID not set in .env');
      return;
    }

    console.log(`🔍 Checking conversion action: ${conversionActionId}`);
    console.log(`   Customer ID: ${customerId}\n`);

    // Query detailed conversion action settings
    const query = `
      SELECT
        conversion_action.id,
        conversion_action.name,
        conversion_action.type,
        conversion_action.status,
        conversion_action.category,
        conversion_action.counting_type,
        conversion_action.click_through_lookback_window_days,
        conversion_action.view_through_lookback_window_days,
        conversion_action.value_settings.default_value,
        conversion_action.value_settings.always_use_default_value
      FROM conversion_action
      WHERE conversion_action.id = ${conversionActionId}
    `;

    const results = await googleAdsClient.customer.query(query);

    if (results.length === 0) {
      console.error('❌ Conversion action not found!');
      console.error('   Make sure GOOGLE_ADS_CONVERSION_ACTION_ID is correct');
      return;
    }

    const conversionAction = results[0].conversion_action;

    console.log('✅ Conversion Action Found\n');
    console.log('Basic Settings:');
    console.log(`  Name: ${conversionAction.name}`);
    console.log(`  ID: ${conversionAction.id}`);
    console.log(`  Type: ${conversionAction.type}`);
    console.log(`  Status: ${conversionAction.status}`);
    console.log(`  Category: ${conversionAction.category}`);
    console.log(`  Counting Type: ${conversionAction.counting_type}\n`);

    console.log('Attribution Windows:');
    console.log(`  Click-through lookback: ${conversionAction.click_through_lookback_window_days} days`);
    console.log(`  View-through lookback: ${conversionAction.view_through_lookback_window_days || 'N/A'} days\n`);

    console.log('Value Settings:');
    console.log(`  Default value: $${conversionAction.value_settings?.default_value || 'N/A'}`);
    console.log(`  Always use default: ${conversionAction.value_settings?.always_use_default_value || 'false'}\n`);

    // Check for common issues
    console.log('🔍 Diagnostic Checks:\n');

    // Check 1: Status
    if (conversionAction.status !== 'ENABLED') {
      console.log('❌ Issue: Conversion action is not ENABLED');
      console.log('   Current status:', conversionAction.status);
      console.log('   → Enable it in Google Ads UI\n');
    } else {
      console.log('✅ Status: ENABLED\n');
    }

    // Check 2: Type
    if (conversionAction.type === 'WEBPAGE') {
      console.log('⚠️  Type: WEBPAGE');
      console.log('   Enhanced conversions require proper configuration');
      console.log('   → Check if "Enhanced conversions" is enabled in the UI\n');
    } else if (conversionAction.type === 'UPLOAD_CLICKS') {
      console.log('✅ Type: UPLOAD_CLICKS (correct for API uploads)\n');
    } else {
      console.log(`ℹ️  Type: ${conversionAction.type}\n`);
    }

    // Check 3: Attribution window
    if (conversionAction.click_through_lookback_window_days < 90) {
      console.log('⚠️  Click-through lookback window is less than 90 days');
      console.log(`   Current: ${conversionAction.click_through_lookback_window_days} days`);
      console.log('   Your buyers are within 90-day window');
      console.log('   → Consider extending the lookback window\n');
    } else {
      console.log('✅ Attribution window: 90 days (matches your data)\n');
    }

    // Check 4: Value settings
    if (conversionAction.value_settings?.always_use_default_value) {
      console.log('⚠️  "Always use default value" is enabled');
      console.log('   This will override your dynamic conversion values!');
      console.log(`   Default value: $${conversionAction.value_settings.default_value}`);
      console.log('   → Disable "Always use default value" to use dynamic values\n');
    } else {
      console.log('✅ Value settings: Using uploaded values (correct)\n');
    }

    // Additional recommendations
    console.log('📋 Next Steps:\n');
    console.log('1. Go to Google Ads → Tools → Conversions');
    console.log('2. Click on "buy_form" conversion action');
    console.log('3. Scroll down to find "Enhanced conversions" section');
    console.log('4. Verify it shows:');
    console.log('   ✓ Enhanced conversions: ON');
    console.log('   ✓ Enhanced conversions for leads: ON');
    console.log('5. If OFF, enable it and wait 24 hours\n');

    console.log('⏱️  Processing Time:');
    console.log('   Enhanced conversions can take 6-24 hours to appear');
    console.log('   Last upload was: (check your logs)\n');

    // Try to get recent conversion stats
    console.log('🔍 Checking recent conversion stats...\n');

    const statsQuery = `
      SELECT
        segments.date,
        metrics.conversions,
        metrics.all_conversions,
        metrics.conversions_value
      FROM conversion_action
      WHERE conversion_action.id = ${conversionActionId}
        AND segments.date DURING LAST_30_DAYS
      ORDER BY segments.date DESC
      LIMIT 7
    `;

    try {
      const statsResults = await googleAdsClient.customer.query(statsQuery);

      if (statsResults.length > 0) {
        console.log('Recent Conversion Data (last 7 days):');
        console.log('─────────────────────────────────────────────');
        statsResults.forEach(row => {
          console.log(`${row.segments.date}: ${row.metrics.conversions || 0} conversions ($${row.metrics.conversions_value || 0})`);
        });
        console.log();
      } else {
        console.log('⚠️  No conversion data in last 30 days');
        console.log('   This confirms conversions are not being processed\n');
      }
    } catch (statsError) {
      console.log('⚠️  Could not fetch conversion stats');
      console.log('   Error:', statsError.message, '\n');
    }

    console.log('=== Diagnostic Complete ===\n');

  } catch (error) {
    logger.error('Diagnostic failed', {
      error: error.message,
      stack: error.stack
    });
    console.error('\n❌ Error:', error.message);

    if (error.message.includes('PERMISSION_DENIED')) {
      console.error('\n⚠️  Permission denied. Check:');
      console.error('   1. Your OAuth refresh token has correct scopes');
      console.error('   2. Your developer token is approved');
      console.error('   3. Customer ID is correct');
    }
  }
}

diagnoseConversionAction();

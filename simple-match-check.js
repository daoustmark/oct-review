#!/usr/bin/env node
require('dotenv').config();
const GoogleAdsClient = require('./src/lib/googleAds');
const StateManager = require('./src/lib/state');

/**
 * Simple match rate check - compares what we uploaded vs what's in Google Ads
 */
async function simpleMatchCheck() {
  console.log('\n=== Simple Match Rate Check ===\n');

  try {
    // Step 1: What did we upload?
    const stateManager = new StateManager();
    await stateManager.load();
    const stats = stateManager.getStats();

    console.log('📤 What We Uploaded:\n');
    console.log(`  Total conversions: ${stats.total_buyers}`);
    console.log(`  Last upload: ${stats.last_run || 'Never'}`);

    // Check GCLID coverage
    const buyers = Object.values(stateManager.state.buyers);
    const withGclid = buyers.filter(b => b.gclid && b.gclid !== null).length;
    const emailOnly = buyers.length - withGclid;

    console.log(`  With GCLID: ${withGclid} (${(withGclid/buyers.length*100).toFixed(0)}%)`);
    console.log(`  Email only: ${emailOnly} (${(emailOnly/buyers.length*100).toFixed(0)}%)\n`);

    if (withGclid === 0) {
      console.log('🚨 CRITICAL: Zero conversions have GCLID!\n');
      console.log('This means:');
      console.log('  - Your form is NOT capturing GCLID from URL');
      console.log('  - All conversions are email-only');
      console.log('  - Match rate will be very low (<10%)\n');
      console.log('Fix: Add GCLID capture to your buy form\n');
      console.log('─────────────────────────────────────────\n');
    }

    // Step 2: Try to check Google Ads (basic approach)
    console.log('📊 Checking Google Ads...\n');

    const googleAdsClient = new GoogleAdsClient();
    await googleAdsClient.initialize();

    // Simple query - just check if conversion action has any data
    const query = `
      SELECT
        conversion_action.id,
        conversion_action.name,
        conversion_action.status
      FROM conversion_action
      WHERE conversion_action.id = ${process.env.GOOGLE_ADS_CONVERSION_ACTION_ID}
    `;

    const results = await googleAdsClient.customer.query(query);

    if (results.length > 0) {
      const action = results[0].conversion_action;
      console.log(`✅ Conversion action exists: ${action.name}`);
      console.log(`   ID: ${action.id}`);
      console.log(`   Status: ${action.status === 2 ? 'ENABLED' : 'Other'}\n`);
    }

    // Step 3: Manual instructions
    console.log('─────────────────────────────────────────\n');
    console.log('📋 MANUAL CHECK REQUIRED:\n');
    console.log('Google Ads API does not provide direct match rate metrics.');
    console.log('You must check manually in the Google Ads UI:\n');

    console.log('1. Go to Google Ads → Tools → Conversions\n');

    console.log('2. Click on "buy_form" conversion action\n');

    console.log('3. Look at the conversion graph (last 90 days)\n');

    console.log('4. Check specific dates:');
    console.log('   - Oct 12, 2025 (today): We uploaded 10 conversions');
    console.log('   - Oct 11, 2025: Original 647 upload?');
    console.log('   - Do you see ANY spike on these dates?\n');

    console.log('5. Calculate match rate:');
    console.log(`   - Uploaded: ${stats.total_buyers} conversions`);
    console.log('   - Reported: ??? (check UI)');
    console.log('   - Match rate = (Reported ÷ Uploaded) × 100\n');

    console.log('─────────────────────────────────────────\n');
    console.log('🎯 Expected Results:\n');

    console.log('Scenario A: Match rate 0-10%');
    console.log('  → No GCLIDs, no UPD → Fix both immediately\n');

    console.log('Scenario B: Match rate 40-60%');
    console.log('  → UPD working but no GCLIDs → Add GCLID capture\n');

    console.log('Scenario C: Match rate 80-100%');
    console.log('  → GCLIDs working → You\'re good!\n');

    console.log('─────────────────────────────────────────\n');
    console.log('🔍 What to Look For in Google Ads UI:\n');

    console.log('Good signs:');
    console.log('  ✅ Conversion graph shows spike on Oct 12');
    console.log('  ✅ Conversion count increases over time');
    console.log('  ✅ Values match what you uploaded ($0.01, $50, $150, $500)\n');

    console.log('Bad signs:');
    console.log('  ❌ Conversion graph is flat at zero');
    console.log('  ❌ No activity on dates you uploaded');
    console.log('  ❌ Conversion count stays at 0\n');

    console.log('If you see bad signs → Match rate is 0% → Critical issue\n');

    console.log('─────────────────────────────────────────\n');
    console.log('🚀 Next Steps:\n');

    if (withGclid === 0) {
      console.log('URGENT: Add GCLID capture to your form\n');

      console.log('Step 1: Add this HTML to your buy form page:\n');
      console.log('```html');
      console.log('<input type="hidden" name="gclid" id="gclid" value="">');
      console.log('```\n');

      console.log('Step 2: Add this JavaScript:\n');
      console.log('```javascript');
      console.log('<script>');
      console.log('(function() {');
      console.log('  // Get GCLID from URL');
      console.log('  const urlParams = new URLSearchParams(window.location.search);');
      console.log('  const gclid = urlParams.get(\'gclid\');');
      console.log('  ');
      console.log('  if (gclid) {');
      console.log('    // Store in hidden field');
      console.log('    document.getElementById(\'gclid\').value = gclid;');
      console.log('    ');
      console.log('    // Store in cookie (90 days)');
      console.log('    document.cookie = `gclid=${gclid}; max-age=7776000; path=/`;');
      console.log('  }');
      console.log('})();');
      console.log('</script>');
      console.log('```\n');

      console.log('Step 3: Update your form handler to send GCLID to ActiveCampaign\n');

      console.log('Step 4: Test by:');
      console.log('  a) Add ?gclid=test123 to your form URL');
      console.log('  b) Submit the form');
      console.log('  c) Check ActiveCampaign for GCLID field = "test123"\n');

      console.log('Step 5: After GCLID is flowing, re-run upload:');
      console.log('  DRY_RUN=false node src/index.js\n');
    } else {
      console.log('Good: Some conversions have GCLIDs');
      console.log('  → Check Google Ads UI for match rate');
      console.log('  → If still low, implement UPD at form submission\n');
    }

    console.log('═════════════════════════════════════════\n');

  } catch (error) {
    console.error('Error:', error.message);
  }
}

simpleMatchCheck();

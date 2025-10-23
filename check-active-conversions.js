#!/usr/bin/env node
require('dotenv').config();
const GoogleAdsClient = require('./src/lib/googleAds');
const logger = require('./src/lib/logger');

/**
 * Check which conversion actions are active and can receive uploads
 */
async function checkActiveConversions() {
  console.log('\n=== Checking Active Conversion Actions ===\n');

  try {
    const googleAdsClient = new GoogleAdsClient();
    await googleAdsClient.initialize();

    const query = `
      SELECT
        conversion_action.id,
        conversion_action.name,
        conversion_action.type,
        conversion_action.status,
        conversion_action.category
      FROM conversion_action
      ORDER BY conversion_action.name
    `;

    const results = await googleAdsClient.customer.query(query);

    console.log('All Conversion Actions:\n');
    console.log('─────────────────────────────────────────────────────────');

    const activeUploadTypes = [];
    const inactiveUploadTypes = [];

    for (const row of results) {
      const conv = row.conversion_action;
      const status = conv.status === 2 ? 'ENABLED' : conv.status === 3 ? 'REMOVED' : conv.status;
      const type = conv.type === 7 ? 'UPLOAD_CLICKS' : conv.type === 8 ? 'UPLOAD_CALLS' : `Type ${conv.type}`;

      const isUploadType = conv.type === 7 || conv.type === 8; // Upload types
      const isEnabled = conv.status === 2;

      console.log(`${conv.name}`);
      console.log(`  ID: ${conv.id}`);
      console.log(`  Status: ${status} ${isEnabled ? '✅' : '❌'}`);
      console.log(`  Type: ${type} ${isUploadType ? '(API Upload)' : ''}`);
      console.log('');

      if (isUploadType && isEnabled) {
        activeUploadTypes.push({
          name: conv.name,
          id: conv.id,
          type: type,
        });
      } else if (isUploadType && !isEnabled) {
        inactiveUploadTypes.push({
          name: conv.name,
          id: conv.id,
          type: type,
        });
      }
    }

    console.log('\n═════════════════════════════════════════════════════════\n');

    if (activeUploadTypes.length > 0) {
      console.log('✅ Active Conversion Actions That Can Receive API Uploads:\n');
      activeUploadTypes.forEach(conv => {
        console.log(`   ${conv.name} (ID: ${conv.id})`);
      });
      console.log('\n💡 You can use any of these for immediate testing:');
      console.log(`   GOOGLE_ADS_CONVERSION_ACTION_ID=${activeUploadTypes[0].id}\n`);
    } else {
      console.log('❌ No active upload-type conversion actions found.\n');
    }

    if (inactiveUploadTypes.length > 0) {
      console.log('⚠️  Inactive Upload-Type Conversion Actions:\n');
      inactiveUploadTypes.forEach(conv => {
        console.log(`   ${conv.name} (ID: ${conv.id}) - Needs activation`);
      });
      console.log('');
    }

    console.log('─────────────────────────────────────────────────────────\n');

    console.log('📋 Next Steps:\n');
    if (activeUploadTypes.length > 0) {
      console.log('Option 1: Use an active conversion action (quick test)');
      console.log(`   Update .env: GOOGLE_ADS_CONVERSION_ACTION_ID=${activeUploadTypes[0].id}`);
      console.log('   Run: DRY_RUN=false TEST_LIMIT=5 node src/index.js\n');

      console.log('Option 2: Fix buy_form conversion action');
      console.log('   1. Go to Google Ads → Conversions → buy_form');
      console.log('   2. Click "Set up import"');
      console.log('   3. Connect API data source');
      console.log('   4. Verify status changes to ENABLED\n');
    } else {
      console.log('1. Go to Google Ads → Conversions → buy_form');
      console.log('2. Click "Set up import"');
      console.log('3. Connect API data source');
      console.log('4. Enable the conversion action\n');
    }

    console.log('═════════════════════════════════════════════════════════\n');

  } catch (error) {
    logger.error('Failed to check conversion actions', {
      error: error.message,
      stack: error.stack
    });
    console.error('\n❌ Error:', error.message);
  }
}

checkActiveConversions();

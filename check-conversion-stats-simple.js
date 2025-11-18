#!/usr/bin/env node
/**
 * Simple conversion stats checker
 */

require('dotenv').config();
const GoogleAdsClient = require('./src/lib/googleAds');

async function checkStats() {
  try {
    const googleAds = new GoogleAdsClient();
    await googleAds.initialize();

    // Simple query for conversion action stats
    const query = `
      SELECT
        conversion_action.id,
        conversion_action.name,
        conversion_action.status,
        conversion_action.type,
        metrics.all_conversions,
        metrics.conversions
      FROM conversion_action
      WHERE conversion_action.id = ${process.env.GOOGLE_ADS_CONVERSION_ACTION_ID}
    `;

    console.log('Querying conversion action stats...\n');

    const results = await googleAds.customer.query(query);

    for (const row of results) {
      console.log('Conversion Action Details:');
      console.log('  Name:', row.conversion_action.name);
      console.log('  ID:', row.conversion_action.id);
      console.log('  Status:', row.conversion_action.status);
      console.log('  Type:', row.conversion_action.type);
      console.log('');
      console.log('Metrics (all time):');
      console.log('  All Conversions:', row.metrics?.all_conversions || 0);
      console.log('  Conversions:', row.metrics?.conversions || 0);
      console.log('');

      const status = row.conversion_action.status;
      if (status === 'ENABLED' || status === 2) {
        console.log('✅ Status: ENABLED');
      } else if (status === 'REMOVED' || status === 3) {
        console.log('❌ Status: REMOVED - This conversion action has been deleted!');
      } else {
        console.log('⚠️  Status:', status);
      }

      const conversions = parseFloat(row.metrics?.conversions || 0);
      if (conversions === 0) {
        console.log('');
        console.log('❌ ZERO CONVERSIONS REPORTED');
        console.log('');
        console.log('This confirms:');
        console.log('  - Uploads are accepted but NOT matched');
        console.log('  - Match rate is 0%');
        console.log('  - Google cannot connect conversions to ad clicks');
      } else {
        console.log('');
        console.log(`✅ ${conversions} conversions reported!`);
        console.log('Match rate is working!');
      }
    }

  } catch (error) {
    console.error('Error:', error);
  }
}

checkStats();

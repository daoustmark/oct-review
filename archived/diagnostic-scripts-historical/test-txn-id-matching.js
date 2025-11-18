#!/usr/bin/env node
/**
 * Test Transaction ID Matching
 *
 * This script uploads buyers who have transaction IDs (ads_txn_id) to Google Ads
 * to test if transaction ID improves match rates.
 *
 * Usage: node test-txn-id-matching.js
 */

require('dotenv').config();
const ActiveCampaignClient = require('./src/lib/activecampaign');
const GoogleAdsClient = require('./src/lib/googleAds');
const DatabaseClient = require('./src/lib/database');
const { calculateConversionValues } = require('./src/lib/calculator');
const logger = require('./src/lib/logger');

async function testTransactionIdMatching() {
  console.log('========================================');
  console.log('Transaction ID Match Rate Test');
  console.log('========================================\n');

  try {
    // Step 1: Fetch buyers from ActiveCampaign
    console.log('Step 1: Fetching buyers from ActiveCampaign...');
    const ac = new ActiveCampaignClient();
    const allBuyers = await ac.fetchBuyerContacts(0);

    // Filter to only buyers with transaction IDs
    const buyersWithTxnId = allBuyers.filter(b => b.ads_txn_id);

    console.log(`Found ${buyersWithTxnId.length} buyers with transaction IDs out of ${allBuyers.length} total`);
    console.log('');

    if (buyersWithTxnId.length === 0) {
      console.log('❌ No buyers with transaction IDs found. Cannot test matching.');
      process.exit(1);
    }

    // Show sample
    console.log('Sample buyers with transaction IDs:');
    buyersWithTxnId.slice(0, 5).forEach((buyer, i) => {
      console.log(`  ${i + 1}. ${buyer.email}`);
      console.log(`     Transaction ID: ${buyer.ads_txn_id}`);
      console.log(`     GCLID: ${buyer.gclid || 'none'}`);
      console.log(`     WBRAID: ${buyer.wbraid || 'none'}`);
      console.log(`     GBRAID: ${buyer.gbraid || 'none'}`);
      console.log('');
    });

    // Step 2: Enrich with database data
    console.log('Step 2: Enriching with database data...');
    const db = new DatabaseClient();
    await db.connect();
    const enrichedBuyers = await db.enrichBuyers(buyersWithTxnId);
    await db.disconnect();
    console.log(`Enriched ${enrichedBuyers.length} buyers\n`);

    // Step 3: Calculate conversion values
    console.log('Step 3: Calculating conversion values...');
    const buyersWithValues = calculateConversionValues(enrichedBuyers);
    console.log(`Calculated values for ${buyersWithValues.length} buyers\n`);

    // Step 4: Upload to Google Ads as NEW conversions
    console.log('Step 4: Uploading to Google Ads as NEW conversions...');
    console.log(`Uploading ${buyersWithValues.length} buyers with transaction IDs...`);
    console.log('Note: These are NEW conversions, not adjustments.');
    console.log('');

    const googleAds = new GoogleAdsClient();
    await googleAds.initialize();

    // Upload one by one to get detailed error messages
    let successful = 0;
    let failed = 0;
    const errors = [];

    for (const buyer of buyersWithValues) {
      try {
        const result = await googleAds.uploadConversion(buyer);
        if (result.success) {
          successful++;
          console.log(`✅ ${buyer.email} - Uploaded successfully`);
        } else {
          failed++;
          errors.push({ email: buyer.email, error: result.error });
          console.log(`❌ ${buyer.email} - Failed: ${result.error}`);
        }
      } catch (error) {
        failed++;
        errors.push({ email: buyer.email, error: error.message });
        console.log(`❌ ${buyer.email} - Error: ${error.message}`);
      }
    }

    const results = {
      successful,
      failed,
      with_gclid: buyersWithValues.filter(b => b.gclid).length,
      with_wbraid: buyersWithValues.filter(b => b.wbraid).length,
      with_gbraid: buyersWithValues.filter(b => b.gbraid).length,
      with_any_click_id: buyersWithValues.filter(b => b.gclid || b.wbraid || b.gbraid).length,
      with_ads_txn_id: buyersWithValues.filter(b => b.ads_txn_id).length,
      email_only: buyersWithValues.filter(b => !b.gclid && !b.wbraid && !b.gbraid).length,
      errors,
    };

    console.log('');
    console.log('========================================');
    console.log('Upload Results:');
    console.log('========================================');
    console.log('Total buyers uploaded:', results.successful);
    console.log('Failed uploads:', results.failed);
    console.log('');
    console.log('Attribution Signals:');
    console.log('  With GCLID:', results.with_gclid);
    console.log('  With WBRAID:', results.with_wbraid);
    console.log('  With GBRAID:', results.with_gbraid);
    console.log('  With any click ID:', results.with_any_click_id);
    console.log('  With transaction ID:', results.with_ads_txn_id);
    console.log('  Email only:', results.email_only);
    console.log('');

    console.log('========================================');
    console.log('Next Steps:');
    console.log('========================================');
    console.log('1. Wait 2-3 hours for Google Ads to process conversions');
    console.log('2. Run: node calculate-match-rate.js');
    console.log('3. Check Google Ads UI → Conversions → "PPC Buyer Lead Signup (GTM)"');
    console.log('4. Compare uploaded count vs. reported conversions');
    console.log('');
    console.log('Expected match rate WITH transaction ID:');
    console.log('  - Best case: 80-100% (transaction ID + click ID)');
    console.log('  - Good case: 60-80% (transaction ID only)');
    console.log('  - Previous: 0-10% (email only, no transaction ID)');
    console.log('');

  } catch (error) {
    console.error('Error:', error.message);
    if (error.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  }
}

testTransactionIdMatching();

#!/usr/bin/env node
/**
 * Diagnose what we're actually sending to Google Ads API
 * Shows the exact payload structure to identify validation errors
 */
require('dotenv').config();

const ActiveCampaignClient = require('./src/lib/activecampaign');
const Database = require('./src/lib/database');
const { calculateConversionValues } = require('./src/lib/calculator');
const StateManager = require('./src/lib/state');
const logger = require('./src/lib/logger');

async function diagnosePayload() {
  console.log('========================================');
  console.log('Google Ads API Payload Diagnostic');
  console.log('========================================\n');

  let db = null;

  try {
    // Initialize services
    const acClient = new ActiveCampaignClient();
    const stateManager = new StateManager();
    db = new Database();

    // Load state
    await stateManager.load();

    // Fetch 5 buyers for analysis
    console.log('Fetching 5 buyers from ActiveCampaign...');
    const buyers = await acClient.fetchBuyerContacts(5);

    if (buyers.length === 0) {
      console.log('❌ No buyers found');
      return;
    }

    // Enrich with database
    console.log('\nEnriching with database...');
    await db.connect();
    const enrichedBuyers = await db.enrichBuyers(buyers);

    // Calculate values
    const buyersWithValues = calculateConversionValues(enrichedBuyers);

    // Find changed buyers
    const changedBuyers = stateManager.findChangedBuyers(buyersWithValues);

    console.log(`\n✓ Found ${changedBuyers.length} buyers with changes\n`);

    // Analyze each buyer's payload
    for (const buyer of changedBuyers) {
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      console.log(`Buyer: ${buyer.email}`);
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

      // Check what identifiers we have
      console.log('\n📋 Available Identifiers:');
      console.log(`  Email:        ${buyer.email}`);
      console.log(`  GCLID:        ${buyer.gclid || '❌ MISSING'}`);
      console.log(`  WBRAID:       ${buyer.wbraid || '❌ MISSING'}`);
      console.log(`  GBRAID:       ${buyer.gbraid || '❌ MISSING'}`);
      console.log(`  Transaction:  ${buyer.ads_txn_id || '❌ MISSING'}`);

      // Check for invalid values
      console.log('\n🔍 Validation Checks:');
      const issues = [];

      // Error 1: Missing required field (41%)
      const hasClickId = buyer.gclid || buyer.wbraid || buyer.gbraid;
      const hasOrderId = buyer.ads_txn_id &&
                         buyer.ads_txn_id.toLowerCase() !== 'none' &&
                         buyer.ads_txn_id.trim() !== '';

      if (!hasClickId && !hasOrderId) {
        issues.push('⚠️  MISSING REQUIRED: No GCLID/BRAID and no order_id (adjustments will fail)');
      }

      // Error 2: Invalid order ID values (26%)
      if (buyer.ads_txn_id) {
        const txnStr = String(buyer.ads_txn_id);
        if (txnStr === 'undefined' || txnStr === 'null' || txnStr.toLowerCase() === 'none' || txnStr === '') {
          issues.push(`⚠️  INVALID ORDER_ID: "${buyer.ads_txn_id}" (literal string "undefined"/"null"/"none")`);
        }
      }

      // Error 3: Too many fields (20%)
      const clickIdCount = [buyer.gclid, buyer.wbraid, buyer.gbraid].filter(x => x).length;
      if (clickIdCount > 1) {
        issues.push(`⚠️  TOO MANY CLICK IDS: Sending ${clickIdCount} click identifiers (only send one)`);
      }

      // Error 4: Can't find conversion (7%)
      if (!buyer.previous_value) {
        issues.push('⚠️  NEW BUYER: No previous conversion exists (adjustment will fail, need initial conversion)');
      }

      if (issues.length > 0) {
        console.log('  ❌ VALIDATION FAILED:');
        issues.forEach(issue => console.log(`    ${issue}`));
      } else {
        console.log('  ✅ All checks passed');
      }

      // Show what would be sent
      console.log('\n📤 Adjustment Payload (what would be sent):');

      const adjustment = {
        conversion_action: `customers/${process.env.GOOGLE_ADS_CUSTOMER_ID}/conversionActions/${process.env.GOOGLE_ADS_CONVERSION_ACTION_ID}`,
        adjustment_type: 'RESTATEMENT',
        adjustment_date_time: new Date().toISOString(),
        conversion_date_time: buyer.date_added,
        restatement_value: {
          adjusted_value: buyer.conversion_value,
          currency_code: 'USD',
        },
      };

      // Add order_id if valid
      if (hasOrderId) {
        adjustment.order_id = buyer.ads_txn_id;
      }

      // Add click ID pairs (prioritize gclid)
      if (buyer.gclid) {
        adjustment.gclid_date_time_pair = {
          gclid: buyer.gclid,
          conversion_date_time: buyer.date_added,
        };
      } else if (buyer.wbraid) {
        adjustment.wbraid_date_time_pair = {
          wbraid: buyer.wbraid,
          conversion_date_time: buyer.date_added,
        };
      } else if (buyer.gbraid) {
        adjustment.gbraid_date_time_pair = {
          gbraid: buyer.gbraid,
          conversion_date_time: buyer.date_added,
        };
      }

      // Fallback to email (will fail)
      if (!hasOrderId && !hasClickId) {
        adjustment.user_identifiers = [
          { hashed_email: 'sha256_hash_here' }
        ];
      }

      console.log(JSON.stringify(adjustment, null, 2));

      console.log('\n💰 Conversion Details:');
      console.log(`  Previous Value:  ${buyer.previous_value ? `$${buyer.previous_value}` : 'NEW (no previous)'}`);
      console.log(`  New Value:       $${buyer.conversion_value}`);
      console.log(`  Change:          ${buyer.previous_value ? (buyer.conversion_value > buyer.previous_value ? '↑ INCREASE' : '↓ DECREASE') : 'NEW CONVERSION'}`);
      console.log(`  Inquiry Count:   ${buyer.inquiry_count}`);
      console.log(`  Has LOI:         ${buyer.has_loi ? 'Yes' : 'No'}`);
      console.log(`  Days Old:        ${Math.ceil((new Date() - new Date(buyer.date_added)) / (1000 * 60 * 60 * 24))}`);

      console.log('\n');
    }

    // Summary statistics
    console.log('\n========================================');
    console.log('Summary Statistics');
    console.log('========================================\n');

    const stats = {
      total: changedBuyers.length,
      with_gclid: changedBuyers.filter(b => b.gclid).length,
      with_wbraid: changedBuyers.filter(b => b.wbraid).length,
      with_gbraid: changedBuyers.filter(b => b.gbraid).length,
      with_any_click_id: changedBuyers.filter(b => b.gclid || b.wbraid || b.gbraid).length,
      with_valid_txn_id: changedBuyers.filter(b => {
        return b.ads_txn_id &&
               b.ads_txn_id.toLowerCase() !== 'none' &&
               b.ads_txn_id !== 'undefined' &&
               b.ads_txn_id !== 'null' &&
               b.ads_txn_id.trim() !== '';
      }).length,
      with_invalid_txn_id: changedBuyers.filter(b => {
        if (!b.ads_txn_id) return false;
        const str = String(b.ads_txn_id);
        return str === 'undefined' || str === 'null' || str.toLowerCase() === 'none' || str === '';
      }).length,
      multiple_click_ids: changedBuyers.filter(b => {
        return [b.gclid, b.wbraid, b.gbraid].filter(x => x).length > 1;
      }).length,
      email_only: changedBuyers.filter(b => {
        const hasClickId = b.gclid || b.wbraid || b.gbraid;
        const hasValidTxn = b.ads_txn_id &&
                            b.ads_txn_id.toLowerCase() !== 'none' &&
                            b.ads_txn_id.trim() !== '';
        return !hasClickId && !hasValidTxn;
      }).length,
      new_buyers: changedBuyers.filter(b => !b.previous_value).length,
    };

    console.log(`Total buyers:              ${stats.total}`);
    console.log(`With GCLID:                ${stats.with_gclid} (${Math.round(stats.with_gclid/stats.total*100)}%)`);
    console.log(`With WBRAID:               ${stats.with_wbraid}`);
    console.log(`With GBRAID:               ${stats.with_gbraid}`);
    console.log(`With any click ID:         ${stats.with_any_click_id} (${Math.round(stats.with_any_click_id/stats.total*100)}%)`);
    console.log(`With valid txn ID:         ${stats.with_valid_txn_id} (${Math.round(stats.with_valid_txn_id/stats.total*100)}%)`);
    console.log(`With INVALID txn ID:       ${stats.with_invalid_txn_id} ⚠️  (${Math.round(stats.with_invalid_txn_id/stats.total*100)}%)`);
    console.log(`Multiple click IDs:        ${stats.multiple_click_ids} ⚠️`);
    console.log(`Email only (will fail):    ${stats.email_only} ❌ (${Math.round(stats.email_only/stats.total*100)}%)`);
    console.log(`New buyers (no previous):  ${stats.new_buyers} ⚠️`);

    // Predicted error distribution
    console.log('\n📊 Predicted Google Ads Errors:');
    const predictions = {
      missing_field: stats.email_only,
      invalid_order_id: stats.with_invalid_txn_id,
      too_many_fields: stats.multiple_click_ids,
      cant_find_conversion: stats.new_buyers,
    };

    const totalPredictedErrors = Object.values(predictions).reduce((a, b) => a + b, 0);
    console.log(`  Missing required field:    ${predictions.missing_field} (${Math.round(predictions.missing_field/stats.total*100)}%)`);
    console.log(`  Invalid order ID:          ${predictions.invalid_order_id} (${Math.round(predictions.invalid_order_id/stats.total*100)}%)`);
    console.log(`  Too many fields:           ${predictions.too_many_fields} (${Math.round(predictions.too_many_fields/stats.total*100)}%)`);
    console.log(`  Can't find conversion:     ${predictions.cant_find_conversion} (${Math.round(predictions.cant_find_conversion/stats.total*100)}%)`);
    console.log(`  Total predicted failures:  ${totalPredictedErrors} / ${stats.total} (${Math.round(totalPredictedErrors/stats.total*100)}%)`);

  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
  } finally {
    if (db) {
      await db.disconnect();
    }
  }
}

diagnosePayload();

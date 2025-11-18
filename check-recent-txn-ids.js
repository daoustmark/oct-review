#!/usr/bin/env node
require('dotenv').config();
const ActiveCampaignClient = require('./src/lib/activecampaign');

async function checkRecentTxnIds() {
  const ac = new ActiveCampaignClient();
  const buyers = await ac.fetchBuyerContacts(0); // All buyers

  console.log('========================================');
  console.log('Transaction ID Capture Analysis');
  console.log('========================================\n');

  // Sort by date (newest first)
  const sorted = buyers.sort((a, b) => new Date(b.date_added) - new Date(a.date_added));

  // Group by week
  const weeklyStats = {};

  for (const buyer of sorted) {
    const date = new Date(buyer.date_added);
    const weekStart = new Date(date);
    weekStart.setDate(weekStart.getDate() - weekStart.getDay()); // Start of week (Sunday)
    const weekKey = weekStart.toISOString().split('T')[0];

    if (!weeklyStats[weekKey]) {
      weeklyStats[weekKey] = {
        total: 0,
        with_txn_id: 0,
        with_gclid: 0,
        with_wbraid: 0,
        with_gbraid: 0,
        with_any_click_id: 0,
        with_valid_identifier: 0,
      };
    }

    const stats = weeklyStats[weekKey];
    stats.total++;

    const hasValidTxn = buyer.ads_txn_id &&
                       buyer.ads_txn_id.toLowerCase() !== 'none' &&
                       buyer.ads_txn_id !== 'undefined' &&
                       buyer.ads_txn_id !== 'null' &&
                       buyer.ads_txn_id.trim() !== '';

    if (hasValidTxn) stats.with_txn_id++;
    if (buyer.gclid) stats.with_gclid++;
    if (buyer.wbraid) stats.with_wbraid++;
    if (buyer.gbraid) stats.with_gbraid++;
    if (buyer.gclid || buyer.wbraid || buyer.gbraid) stats.with_any_click_id++;
    if (hasValidTxn || buyer.gclid || buyer.wbraid || buyer.gbraid) stats.with_valid_identifier++;
  }

  // Sort weeks chronologically
  const weeks = Object.keys(weeklyStats).sort();

  console.log('Weekly Transaction ID Capture Rates:\n');
  console.log('Week Starting | Total | Txn ID | GCLID | WBRAID | GBRAID | Any ID | Uploadable | Txn% | Upload%');
  console.log('─'.repeat(105));

  for (const week of weeks) {
    const s = weeklyStats[week];
    const txnPct = Math.round((s.with_txn_id / s.total) * 100);
    const uploadPct = Math.round((s.with_valid_identifier / s.total) * 100);

    console.log(
      `${week.padEnd(13)} | ${String(s.total).padStart(5)} | ` +
      `${String(s.with_txn_id).padStart(6)} | ` +
      `${String(s.with_gclid).padStart(5)} | ` +
      `${String(s.with_wbraid).padStart(6)} | ` +
      `${String(s.with_gbraid).padStart(6)} | ` +
      `${String(s.with_any_click_id).padStart(6)} | ` +
      `${String(s.with_valid_identifier).padStart(10)} | ` +
      `${String(txnPct).padStart(4)}% | ` +
      `${String(uploadPct).padStart(7)}%`
    );
  }

  // Find when txn IDs started appearing
  const withTxn = sorted.filter(b => {
    return b.ads_txn_id &&
           b.ads_txn_id.toLowerCase() !== 'none' &&
           b.ads_txn_id !== 'undefined' &&
           b.ads_txn_id !== 'null' &&
           b.ads_txn_id.trim() !== '';
  });

  if (withTxn.length > 0) {
    const oldest = withTxn[withTxn.length - 1];
    const newest = withTxn[0];

    console.log('\n========================================');
    console.log('Transaction ID Timeline:');
    console.log('========================================');
    console.log(`First appeared: ${oldest.date_added} (${oldest.email})`);
    console.log(`Most recent:    ${newest.date_added} (${newest.email})`);
    console.log(`Total with txn ID: ${withTxn.length}`);

    // Calculate capture rate for last 7 days
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const lastWeek = buyers.filter(b => new Date(b.date_added) >= sevenDaysAgo);
    const lastWeekWithTxn = lastWeek.filter(b => {
      return b.ads_txn_id &&
             b.ads_txn_id.toLowerCase() !== 'none' &&
             b.ads_txn_id !== 'undefined' &&
             b.ads_txn_id !== 'null' &&
             b.ads_txn_id.trim() !== '';
    });

    console.log('\n========================================');
    console.log('Last 7 Days Performance:');
    console.log('========================================');
    console.log(`Total buyers: ${lastWeek.length}`);
    console.log(`With txn ID: ${lastWeekWithTxn.length} (${Math.round(lastWeekWithTxn.length/lastWeek.length*100)}%)`);

    // Show sample txn IDs from recent buyers
    console.log('\n========================================');
    console.log('Sample Transaction IDs (most recent 10):');
    console.log('========================================');
    for (let i = 0; i < Math.min(10, withTxn.length); i++) {
      const b = withTxn[i];
      console.log(`${b.date_added.split('T')[0]} | ${b.email.padEnd(35)} | ${b.ads_txn_id}`);
    }
  }
}

checkRecentTxnIds().catch(err => console.error('Error:', err.message));

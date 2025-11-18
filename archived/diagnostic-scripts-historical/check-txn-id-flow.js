#!/usr/bin/env node
/**
 * Check transaction ID and GCLID capture by date - see when buyers were added vs today
 */
require('dotenv').config();
const ActiveCampaignClient = require('./src/lib/activecampaign');

async function checkTxnIdFlow() {
  const ac = new ActiveCampaignClient();
  const buyers = await ac.fetchBuyerContacts(0); // All buyers

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  console.log('========================================');
  console.log('Transaction ID & GCLID Flow Analysis');
  console.log('========================================');
  console.log(`Today's date: ${today.toISOString().split('T')[0]}\n`);

  // Sort by date added (newest first)
  const sorted = buyers.sort((a, b) => new Date(b.date_added) - new Date(a.date_added));

  console.log('Recent Buyers (Last 30):');
  console.log('─'.repeat(120));
  console.log('Email'.padEnd(40) + ' | Date Added'.padEnd(15) + ' | Days Ago | Txn ID'.padEnd(40) + ' | GCLID');
  console.log('─'.repeat(120));

  sorted.slice(0, 30).forEach(buyer => {
    const dateAdded = new Date(buyer.date_added);
    const daysAgo = Math.floor((today - dateAdded) / (1000 * 60 * 60 * 24));
    const dateStr = buyer.date_added.split('T')[0];

    const hasValidTxn = buyer.ads_txn_id &&
                       buyer.ads_txn_id.toLowerCase() !== 'none' &&
                       buyer.ads_txn_id !== 'undefined' &&
                       buyer.ads_txn_id !== 'null' &&
                       buyer.ads_txn_id.trim() !== '';

    const txnDisplay = hasValidTxn ? buyer.ads_txn_id.substring(0, 36) : '❌ NONE';
    const gclidDisplay = buyer.gclid || (buyer.gbraid ? 'GBRAID' : (buyer.wbraid ? 'WBRAID' : '❌ NONE'));

    console.log(
      buyer.email.padEnd(40) + ' | ' +
      dateStr.padEnd(13) + ' | ' +
      String(daysAgo).padStart(8) + ' | ' +
      txnDisplay.padEnd(38) + ' | ' +
      gclidDisplay
    );
  });

  // Group by age bracket
  console.log('\n========================================');
  console.log('Identifier Coverage by Age Bracket');
  console.log('========================================\n');

  const brackets = [
    { name: '0-2 days (very recent)', min: 0, max: 2 },
    { name: '3-7 days (recent)', min: 3, max: 7 },
    { name: '8-14 days (1-2 weeks)', min: 8, max: 14 },
    { name: '15-30 days (2-4 weeks)', min: 15, max: 30 },
    { name: '31-60 days (1-2 months)', min: 31, max: 60 },
    { name: '61-90 days (2-3 months)', min: 61, max: 90 },
  ];

  brackets.forEach(bracket => {
    const inBracket = buyers.filter(b => {
      const daysAgo = Math.floor((today - new Date(b.date_added)) / (1000 * 60 * 60 * 24));
      return daysAgo >= bracket.min && daysAgo <= bracket.max;
    });

    const withTxn = inBracket.filter(b => {
      return b.ads_txn_id &&
             b.ads_txn_id.toLowerCase() !== 'none' &&
             b.ads_txn_id !== 'undefined' &&
             b.ads_txn_id !== 'null' &&
             b.ads_txn_id.trim() !== '';
    });

    const withGclid = inBracket.filter(b => b.gclid);
    const withAnyClick = inBracket.filter(b => b.gclid || b.gbraid || b.wbraid);

    const txnPct = inBracket.length > 0 ? Math.round((withTxn.length / inBracket.length) * 100) : 0;
    const gclidPct = inBracket.length > 0 ? Math.round((withGclid.length / inBracket.length) * 100) : 0;
    const clickPct = inBracket.length > 0 ? Math.round((withAnyClick.length / inBracket.length) * 100) : 0;

    console.log(`${bracket.name.padEnd(30)} | Total: ${String(inBracket.length).padStart(3)} | Txn ID: ${String(withTxn.length).padStart(2)} (${String(txnPct).padStart(3)}%) | GCLID: ${String(withGclid.length).padStart(2)} (${String(gclidPct).padStart(3)}%) | Any Click: ${String(withAnyClick.length).padStart(2)} (${String(clickPct).padStart(3)}%)`);
  });

  // Focus on the 5 transaction IDs that failed
  console.log('\n========================================');
  console.log('Failed Transaction IDs from Last Upload');
  console.log('========================================\n');

  const failedTxnIds = [
    '62e580a9-6775-4b3d-b9e3-54f54e197bf5',
    '85122d3c-428f-4ba2-b11e-ba093574ae47',
    '5c077b4e-49a6-423e-b6df-025f14e41753',
    'edc07c33-a1c0-486d-b41b-4313a0448cb6',
    'b7079086-b4a6-43b0-bf76-6c2915e96bf4',
  ];

  console.log('Looking for these transaction IDs in ActiveCampaign...\n');

  failedTxnIds.forEach(txnId => {
    const buyer = buyers.find(b => b.ads_txn_id === txnId);
    if (buyer) {
      const dateAdded = new Date(buyer.date_added);
      const daysAgo = Math.floor((today - dateAdded) / (1000 * 60 * 60 * 24));
      const hoursAgo = Math.floor((today - dateAdded) / (1000 * 60 * 60));

      console.log(`✓ Found: ${buyer.email}`);
      console.log(`  Date Added: ${buyer.date_added}`);
      console.log(`  Age: ${daysAgo} days (${hoursAgo} hours ago)`);
      console.log(`  Status: ${daysAgo < 2 ? '⏳ TOO RECENT - Google needs 24-48 hours' : '⚠️  Should be matched by now'}`);
      console.log('');
    } else {
      console.log(`❌ Not found: ${txnId}`);
      console.log('');
    }
  });

  // Summary
  console.log('========================================');
  console.log('Summary');
  console.log('========================================\n');

  const totalWithTxn = buyers.filter(b => {
    return b.ads_txn_id &&
           b.ads_txn_id.toLowerCase() !== 'none' &&
           b.ads_txn_id !== 'undefined' &&
           b.ads_txn_id !== 'null' &&
           b.ads_txn_id.trim() !== '';
  }).length;

  const totalWithGclid = buyers.filter(b => b.gclid).length;
  const totalWithAnyClick = buyers.filter(b => b.gclid || b.gbraid || b.wbraid).length;

  console.log(`Total buyers (90-day window): ${buyers.length}`);
  console.log(`With transaction ID: ${totalWithTxn} (${Math.round(totalWithTxn/buyers.length*100)}%)`);
  console.log(`With GCLID: ${totalWithGclid} (${Math.round(totalWithGclid/buyers.length*100)}%)`);
  console.log(`With any click ID: ${totalWithAnyClick} (${Math.round(totalWithAnyClick/buyers.length*100)}%)`);
  console.log(`\nUploadable (transaction ID only): ${totalWithTxn}`);
}

checkTxnIdFlow().catch(err => console.error('Error:', err.message));

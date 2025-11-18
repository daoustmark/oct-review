#!/usr/bin/env node
require('dotenv').config();
const ActiveCampaignClient = require('./src/lib/activecampaign');

async function checkTxnIdCoverage() {
  const ac = new ActiveCampaignClient();
  const buyers = await ac.fetchBuyerContacts(0); // All buyers

  const withTxnId = buyers.filter(b => {
    return b.ads_txn_id &&
           b.ads_txn_id.toLowerCase() !== 'none' &&
           b.ads_txn_id.trim() !== '';
  });

  const withClickId = buyers.filter(b => b.gclid || b.wbraid || b.gbraid);
  const withBoth = buyers.filter(b => {
    const hasTxn = b.ads_txn_id && b.ads_txn_id.toLowerCase() !== 'none' && b.ads_txn_id.trim() !== '';
    const hasClick = b.gclid || b.wbraid || b.gbraid;
    return hasTxn || hasClick;
  });

  console.log('Identifier Coverage (90-day window):');
  console.log('Total buyers:', buyers.length);
  console.log('With transaction ID:', withTxnId.length, '(' + Math.round(withTxnId.length/buyers.length*100) + '%)');
  console.log('With click ID:', withClickId.length, '(' + Math.round(withClickId.length/buyers.length*100) + '%)');
  console.log('With either:', withBoth.length, '(' + Math.round(withBoth.length/buyers.length*100) + '%)');
  console.log('\nMissing both (will fail):', buyers.length - withBoth.length);

  // Show when txn IDs started appearing
  if (withTxnId.length > 0) {
    const sorted = withTxnId.sort((a, b) => new Date(a.date_added) - new Date(b.date_added));
    console.log('\nFirst buyer with txn ID:', sorted[0].email, 'on', sorted[0].date_added);
    console.log('Most recent:', sorted[sorted.length-1].email, 'on', sorted[sorted.length-1].date_added);
  }
}

checkTxnIdCoverage().catch(err => console.error('Error:', err.message));

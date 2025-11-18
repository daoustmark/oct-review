#!/usr/bin/env node

/**
 * Check recent buyers from ActiveCampaign and their click ID coverage
 */

require('dotenv').config();
const ActiveCampaignClient = require('./src/lib/activecampaign');
const logger = require('./src/lib/logger');

async function main() {
  const days = parseInt(process.argv[2]) || 5;

  console.log(`\n=== CHECKING BUYERS ADDED IN LAST ${days} DAYS ===\n`);

  const ac = new ActiveCampaignClient();

  try {
    // Fetch all buyers (with 90-day window)
    const allBuyers = await ac.fetchBuyerContacts();

    // Calculate cutoff date
    const now = new Date();
    const cutoff = new Date(now.getTime() - (days * 24 * 60 * 60 * 1000));

    // Filter to recent buyers
    const recentBuyers = allBuyers.filter(buyer => {
      const addedDate = new Date(buyer.date_added);
      return addedDate >= cutoff;
    });

    console.log(`Total buyers in 90-day window: ${allBuyers.length}`);
    console.log(`Buyers added in last ${days} days: ${recentBuyers.length}\n`);

    if (recentBuyers.length === 0) {
      console.log('No buyers added in the specified window.');
      console.log('\nTrying wider windows...\n');

      const windows = [7, 14, 30];
      for (const w of windows) {
        const cutoffW = new Date(now.getTime() - (w * 24 * 60 * 60 * 1000));
        const count = allBuyers.filter(b => new Date(b.date_added) >= cutoffW).length;
        const withClickId = allBuyers.filter(b => {
          const addedDate = new Date(b.date_added);
          return addedDate >= cutoffW && (b.gclid || b.wbraid || b.gbraid);
        }).length;

        const rate = count > 0 ? ((withClickId / count) * 100).toFixed(1) : 0;
        console.log(`Last ${w} days: ${count} buyers, ${withClickId} with click IDs (${rate}%)`);
      }

      return;
    }

    // Analyze click ID coverage
    let withGclid = 0;
    let withWbraid = 0;
    let withGbraid = 0;
    let withAny = 0;

    console.log('Recent buyers:\n');

    recentBuyers.forEach(buyer => {
      const hasGclid = !!buyer.gclid;
      const hasWbraid = !!buyer.wbraid;
      const hasGbraid = !!buyer.gbraid;
      const hasAny = hasGclid || hasWbraid || hasGbraid;

      if (hasGclid) withGclid++;
      if (hasWbraid) withWbraid++;
      if (hasGbraid) withGbraid++;
      if (hasAny) withAny++;

      const clickIdType = hasGclid ? 'GCLID' : hasWbraid ? 'WBRAID' : hasGbraid ? 'GBRAID' : 'NONE';
      const daysAgo = Math.floor((now - new Date(buyer.date_added)) / (1000 * 60 * 60 * 24));

      console.log(`  ${buyer.email}`);
      console.log(`    Added: ${daysAgo} days ago (${buyer.date_added})`);
      console.log(`    Click ID: ${clickIdType}`);
      if (hasGclid) console.log(`    GCLID: ${buyer.gclid}`);
      if (hasWbraid) console.log(`    WBRAID: ${buyer.wbraid}`);
      if (hasGbraid) console.log(`    GBRAID: ${buyer.gbraid}`);
      console.log('');
    });

    console.log('\n=== SUMMARY ===');
    console.log(`Total recent buyers: ${recentBuyers.length}`);
    console.log(`With GCLID: ${withGclid}`);
    console.log(`With WBRAID: ${withWbraid}`);
    console.log(`With GBRAID: ${withGbraid}`);
    console.log(`With ANY click ID: ${withAny}`);
    console.log(`Email only: ${recentBuyers.length - withAny}`);
    console.log(`\nClick ID capture rate: ${((withAny / recentBuyers.length) * 100).toFixed(1)}%`);

    // Note: Some buyers might have multiple click IDs
    const total_ids = withGclid + withWbraid + withGbraid;
    if (total_ids > withAny) {
      console.log(`\nNote: ${total_ids - withAny} buyers have multiple click IDs`);
    }

  } catch (error) {
    logger.error('Error fetching buyers:', error);
    throw error;
  }
}

main().catch(console.error);

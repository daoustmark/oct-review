#!/usr/bin/env node
/**
 * Test GCLID Capture from ActiveCampaign
 *
 * Analyzes recent buyers to verify GCLID capture is working
 */

require('dotenv').config();
const ActiveCampaignClient = require('./src/lib/activecampaign');
const logger = require('./src/lib/logger');

async function testGCLIDCapture() {
  try {
    console.log('🔍 Testing GCLID Capture - Fetching Recent Buyers...\n');

    const ac = new ActiveCampaignClient();

    // Fetch most recent 50 buyers for better sample
    const buyers = await ac.fetchBuyerContacts(50);

    console.log(`Found ${buyers.length} buyers from last 90 days\n`);

    let withGCLID = 0;
    let withoutGCLID = 0;
    let withWBRAID = 0;
    let withGBRAID = 0;
    let withTransactionID = 0;

    const recent = [];
    const recentWithGCLID = [];
    const recentWithoutGCLID = [];

    buyers.forEach(buyer => {
      const hasGCLID = buyer.gclid && buyer.gclid !== 'NONE' && buyer.gclid.trim() !== '';
      const hasWBRAID = buyer.wbraid && buyer.wbraid !== 'NONE' && buyer.wbraid.trim() !== '';
      const hasGBRAID = buyer.gbraid && buyer.gbraid !== 'NONE' && buyer.gbraid.trim() !== '';
      const hasTxnID = buyer.ads_txn_id && buyer.ads_txn_id !== 'NONE' && buyer.ads_txn_id.trim() !== '';

      if (hasGCLID) {
        withGCLID++;
        if (recentWithGCLID.length < 5) {
          recentWithGCLID.push(buyer);
        }
      }
      if (hasWBRAID) withWBRAID++;
      if (hasGBRAID) withGBRAID++;
      if (hasTxnID) withTransactionID++;

      if (!hasGCLID && !hasWBRAID && !hasGBRAID) {
        withoutGCLID++;
        if (recentWithoutGCLID.length < 5) {
          recentWithoutGCLID.push(buyer);
        }
      }

      // Show first 15 for inspection
      if (recent.length < 15) {
        const daysOld = Math.floor((new Date() - new Date(buyer.date_added)) / (1000 * 60 * 60 * 24));
        recent.push({
          email: buyer.email.substring(0, 25),
          days_old: daysOld,
          gclid: hasGCLID ? '✓ YES' : '✗ NO',
          wbraid: hasWBRAID ? 'YES' : 'NO',
          gbraid: hasGBRAID ? 'YES' : 'NO',
          txn_id: hasTxnID ? '✓' : '✗'
        });
      }
    });

    console.log('📊 GCLID CAPTURE STATISTICS');
    console.log('='.repeat(60));
    console.log(`Total buyers analyzed: ${buyers.length}`);
    console.log(`With GCLID: ${withGCLID} (${(withGCLID/buyers.length*100).toFixed(1)}%)`);
    console.log(`With WBRAID: ${withWBRAID} (${(withWBRAID/buyers.length*100).toFixed(1)}%)`);
    console.log(`With GBRAID: ${withGBRAID} (${(withGBRAID/buyers.length*100).toFixed(1)}%)`);
    console.log(`With Transaction ID: ${withTransactionID} (${(withTransactionID/buyers.length*100).toFixed(1)}%)`);
    console.log(`Without any click ID: ${withoutGCLID} (${(withoutGCLID/buyers.length*100).toFixed(1)}%)`);
    console.log('');

    console.log('📋 SAMPLE OF MOST RECENT 15 BUYERS');
    console.log('='.repeat(60));
    console.table(recent);

    // Detailed look at buyers with GCLID
    if (recentWithGCLID.length > 0) {
      console.log('\n✅ RECENT BUYERS WITH GCLID (first 5):');
      console.log('='.repeat(60));
      recentWithGCLID.forEach((buyer, i) => {
        const daysOld = Math.floor((new Date() - new Date(buyer.date_added)) / (1000 * 60 * 60 * 24));
        console.log(`\n${i + 1}. ${buyer.email}`);
        console.log(`   Date Added: ${buyer.date_added} (${daysOld} days ago)`);
        console.log(`   GCLID: ${buyer.gclid.substring(0, 60)}...`);
        console.log(`   GCLID Length: ${buyer.gclid.length} chars`);
        if (buyer.ads_txn_id && buyer.ads_txn_id !== 'NONE') {
          console.log(`   Transaction ID: ${buyer.ads_txn_id}`);
        }
      });
    }

    // Show buyers without GCLID
    if (recentWithoutGCLID.length > 0) {
      console.log('\n\n❌ RECENT BUYERS WITHOUT GCLID (first 5):');
      console.log('='.repeat(60));
      recentWithoutGCLID.forEach((buyer, i) => {
        const daysOld = Math.floor((new Date() - new Date(buyer.date_added)) / (1000 * 60 * 60 * 24));
        console.log(`\n${i + 1}. ${buyer.email}`);
        console.log(`   Date Added: ${buyer.date_added} (${daysOld} days ago)`);
        console.log(`   GCLID value: ${JSON.stringify(buyer.gclid)}`);
        console.log(`   WBRAID: ${JSON.stringify(buyer.wbraid)}`);
        console.log(`   GBRAID: ${JSON.stringify(buyer.gbraid)}`);
      });
    }

    // Focus on very recent buyers (last 7 days)
    const veryRecent = buyers.filter(b => {
      const daysOld = Math.floor((new Date() - new Date(b.date_added)) / (1000 * 60 * 60 * 24));
      return daysOld <= 7;
    });

    if (veryRecent.length > 0) {
      const veryRecentWithGCLID = veryRecent.filter(b => b.gclid && b.gclid !== 'NONE' && b.gclid.trim() !== '').length;
      const captureRate = (veryRecentWithGCLID / veryRecent.length * 100);

      console.log('\n\n🕐 LAST 7 DAYS ANALYSIS (Most Relevant):');
      console.log('='.repeat(60));
      console.log(`Buyers added in last 7 days: ${veryRecent.length}`);
      console.log(`With GCLID: ${veryRecentWithGCLID} (${captureRate.toFixed(1)}%)`);
      console.log(`Without GCLID: ${veryRecent.length - veryRecentWithGCLID} (${(100 - captureRate).toFixed(1)}%)`);

      console.log('\n🎯 ASSESSMENT (Last 7 Days):');
      if (captureRate >= 80) {
        console.log('✅ EXCELLENT - GCLID capture is working well!');
      } else if (captureRate >= 50) {
        console.log('⚠️  MODERATE - GCLID capture needs improvement');
        console.log('   Action: Check LeadPages form configuration (both mobile and desktop)');
      } else if (captureRate >= 20) {
        console.log('❌ POOR - GCLID capture has significant issues');
        console.log('   Action: Verify hidden field names match in both forms');
      } else {
        console.log('🚨 CRITICAL - GCLID capture is not working');
        console.log('   Action: Check JavaScript is loading on valuation form pages');
      }
    } else {
      console.log('\n\n⚠️  No buyers added in last 7 days - cannot assess current capture rate');
    }

    // Overall assessment
    const captureRate = (withGCLID / buyers.length * 100);
    console.log('\n\n📈 OVERALL ASSESSMENT (All 90 Days):');
    console.log('='.repeat(60));
    if (captureRate >= 80) {
      console.log('✅ EXCELLENT overall, but check 7-day stats above for current performance');
    } else if (captureRate >= 50) {
      console.log('⚠️  MODERATE - Many older buyers lack GCLIDs');
      console.log('   This is expected if GCLID capture was recently fixed');
    } else if (captureRate >= 20) {
      console.log('❌ POOR - Low GCLID coverage across time');
    } else {
      console.log('🚨 CRITICAL - Very few buyers have GCLIDs');
    }

    console.log('\n💡 NEXT STEPS:');
    console.log('1. Focus on "Last 7 Days" stats above - that shows current performance');
    console.log('2. If last 7 days shows <80%, check LeadPages form fields (mobile + desktop)');
    console.log('3. Test by clicking your own ad and submitting a test form');
    console.log('4. Verify GCLID appears in ActiveCampaign for your test submission');

  } catch (error) {
    console.error('❌ Error testing GCLID capture:', error.message);
    console.error(error);
    process.exit(1);
  }
}

// Run the test
testGCLIDCapture();

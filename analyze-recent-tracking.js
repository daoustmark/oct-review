#!/usr/bin/env node

/**
 * Analyzes click ID tracking success rate for recently added buyers
 * based on cron log output
 */

const fs = require('fs');

const logFile = process.argv[2] || '/Users/markdaoust/Downloads/logs.1761219211435.log';
const dayWindow = parseInt(process.argv[3]) || 5;

console.log(`Analyzing: ${logFile}`);
console.log(`Window: Last ${dayWindow} days\n`);

const logContent = fs.readFileSync(logFile, 'utf8');

// Extract the summary stats from logs
const gclid = logContent.match(/"with_gclid":\s*(\d+)/);
const wbraid = logContent.match(/"with_wbraid":\s*(\d+)/);
const gbraid = logContent.match(/"with_gbraid":\s*(\d+)/);
const anyClickId = logContent.match(/"with_any_click_id":\s*(\d+)/);
const emailOnly = logContent.match(/"email_only":\s*(\d+)/);
const total = logContent.match(/"total":\s*(\d+)/);

console.log('=== OVERALL STATS (90-day window) ===');
console.log('Total buyers:', total ? total[1] : 'unknown');
console.log('With GCLID:', gclid ? gclid[1] : 0);
console.log('With WBRAID:', wbraid ? wbraid[1] : 0);
console.log('With GBRAID:', gbraid ? gbraid[1] : 0);
console.log('With ANY click ID:', anyClickId ? anyClickId[1] : 0);
console.log('Email only:', emailOnly ? emailOnly[1] : 0);

if (anyClickId && total) {
  const rate = (parseInt(anyClickId[1]) / parseInt(total[1])) * 100;
  console.log(`Overall click ID rate: ${rate.toFixed(1)}%`);
}

console.log('\n=== RECENT BUYER ANALYSIS ===');

// Parse buyer data from logs - look for the sample buyers section
const buyerPattern = /\[INFO\]\s+([^\s@]+@[^\s{]+)\s*\{[^}]*"days_since_added":\s*(\d+)/g;
const buyers = [];
let match;

while ((match = buyerPattern.exec(logContent)) !== null) {
  buyers.push({
    email: match[1],
    days: parseInt(match[2])
  });
}

console.log(`Found ${buyers.length} buyers in log sample`);

const recentBuyers = buyers.filter(b => b.days <= dayWindow);
console.log(`Buyers added in last ${dayWindow} days: ${recentBuyers.length}`);

if (recentBuyers.length > 0) {
  console.log('\nRecent buyers:');
  recentBuyers.forEach(b => {
    console.log(`  ${b.email} - ${b.days} days ago`);
  });
  console.log('\nNOTE: This is only a sample. Logs only show first 10 buyers.');
  console.log('For complete analysis, we need the actual state file from Railway.');
} else {
  console.log('\nNo buyers found in last', dayWindow, 'days in the log sample.');
  console.log('\nBuyer age distribution (from sample):');
  const ranges = [5, 7, 14, 30, 60, 90];
  ranges.forEach(days => {
    const count = buyers.filter(b => b.days <= days).length;
    console.log(`  Last ${days} days: ${count} buyers`);
  });
}

console.log('\n=== CONVERSION ADJUSTMENT CHECK ===');

// Check if adjustments are being processed
const newConversions = logContent.match(/"new_conversions":\s*(\d+)/g);
const adjustments = logContent.match(/"adjustments":\s*(\d+)/g);
const adjustmentsSuccess = logContent.match(/"adjustments_success":\s*(\d+)/g);

console.log('New conversions uploaded:', newConversions ? newConversions[0] : 'unknown');
console.log('Adjustments sent:', adjustments ? adjustments[0] : 'unknown');
console.log('Adjustments successful:', adjustmentsSuccess ? adjustmentsSuccess[0] : 'unknown');

const noStateFile = logContent.includes('No state file found, creating new state');
if (noStateFile) {
  console.log('\n⚠️  IMPORTANT: State file was recreated - all buyers treated as new');
  console.log('This explains why adjustments = 0 (expected for first run)');
  console.log('Future runs should show conversion adjustments for value changes.');
}

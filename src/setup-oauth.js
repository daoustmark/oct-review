#!/usr/bin/env node
/**
 * OAuth2 Setup Script for Google Ads API
 *
 * This script helps you generate a refresh token for Google Ads API access.
 * Run this ONCE to get your refresh token, then add it to .env
 */

require('dotenv').config();
const { google } = require('googleapis');
const readline = require('readline');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function question(prompt) {
  return new Promise(resolve => rl.question(prompt, resolve));
}

async function setupOAuth() {
  console.log('========================================');
  console.log('Google Ads API - OAuth2 Setup');
  console.log('========================================\n');

  // Get credentials from user
  const clientId = await question('Enter your OAuth2 Client ID: ');
  const clientSecret = await question('Enter your OAuth2 Client Secret: ');

  // Create OAuth2 client
  const oauth2Client = new google.auth.OAuth2(
    clientId,
    clientSecret,
    'urn:ietf:wg:oauth:2.0:oob' // Special redirect for desktop apps
  );

  // Generate authorization URL
  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: ['https://www.googleapis.com/auth/adwords'],
  });

  console.log('\n========================================');
  console.log('STEP 1: Authorize the application');
  console.log('========================================');
  console.log('\nOpen this URL in your browser:\n');
  console.log(authUrl);
  console.log('\n');

  const code = await question('Enter the authorization code from the browser: ');

  try {
    console.log('\nExchanging code for tokens...');
    const { tokens } = await oauth2Client.getToken(code);

    console.log('\n========================================');
    console.log('SUCCESS! Your credentials:');
    console.log('========================================\n');

    console.log('Add these to your .env file:\n');
    console.log(`GOOGLE_ADS_CLIENT_ID=${clientId}`);
    console.log(`GOOGLE_ADS_CLIENT_SECRET=${clientSecret}`);
    console.log(`GOOGLE_ADS_REFRESH_TOKEN=${tokens.refresh_token}`);
    console.log('\n');

    console.log('Your .env should look like:');
    console.log('----------------------------------------');
    console.log('GOOGLE_ADS_DEVELOPER_TOKEN=<your_developer_token>');
    console.log('GOOGLE_ADS_CUSTOMER_ID=<your_customer_id>');
    console.log('GOOGLE_ADS_CONVERSION_ACTION_ID=<your_conversion_action_id>');
    console.log(`GOOGLE_ADS_CLIENT_ID=${clientId}`);
    console.log(`GOOGLE_ADS_CLIENT_SECRET=${clientSecret}`);
    console.log(`GOOGLE_ADS_REFRESH_TOKEN=${tokens.refresh_token}`);
    console.log('----------------------------------------\n');

    console.log('Setup complete! You can now run the sync.');

  } catch (error) {
    console.error('\nError getting tokens:', error.message);
    process.exit(1);
  }

  rl.close();
}

setupOAuth();

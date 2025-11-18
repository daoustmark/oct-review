#!/usr/bin/env node
/**
 * Test ActiveCampaign Authentication
 *
 * This script verifies that AC credentials are valid and can connect to the API.
 * Useful for diagnosing 403 Forbidden errors.
 */

require('dotenv').config();
const axios = require('axios');

async function testAuth() {
  console.log('========================================');
  console.log('ActiveCampaign Authentication Test');
  console.log('========================================\n');

  // Check environment variables
  const baseUrl = process.env.AC_BASE_URL;
  const apiKey = process.env.AC_API_KEY;
  const listId = process.env.AC_LIST_ID;

  console.log('Environment Variables:');
  console.log('  AC_BASE_URL:', baseUrl || 'NOT SET');
  console.log('  AC_API_KEY:', apiKey ? `${apiKey.substring(0, 10)}...${apiKey.slice(-4)} (${apiKey.length} chars)` : 'NOT SET');
  console.log('  AC_LIST_ID:', listId || 'NOT SET');
  console.log('');

  if (!baseUrl || !apiKey) {
    console.error('❌ ERROR: AC_BASE_URL or AC_API_KEY not set in environment');
    process.exit(1);
  }

  // Create axios client
  const client = axios.create({
    baseURL: baseUrl,
    headers: {
      'Api-Token': apiKey,
      'Content-Type': 'application/json',
    },
  });

  // Test 1: Get account info
  console.log('Test 1: Fetching account info...');
  try {
    const response = await client.get('/api/3/users/me');
    console.log('✅ SUCCESS: Authentication works!');
    console.log('  Account:', response.data.user?.username || 'Unknown');
    console.log('  User ID:', response.data.user?.id || 'Unknown');
    console.log('');
  } catch (error) {
    console.error('❌ FAILED: Authentication failed');
    console.error('  Status:', error.response?.status || 'No response');
    console.error('  Message:', error.message);
    console.error('  Response:', JSON.stringify(error.response?.data, null, 2));
    console.log('');

    if (error.response?.status === 403) {
      console.log('💡 DIAGNOSIS: 403 Forbidden error suggests:');
      console.log('  1. API key is invalid or expired');
      console.log('  2. API key was regenerated in ActiveCampaign');
      console.log('  3. API key is from wrong ActiveCampaign account');
      console.log('  4. API access is disabled for this account');
      console.log('');
      console.log('📝 SOLUTION:');
      console.log('  1. Go to ActiveCampaign → Settings → Developer');
      console.log('  2. Copy the API URL (should match AC_BASE_URL)');
      console.log('  3. Copy the API Key');
      console.log('  4. Update Railway environment variables:');
      console.log('     - AC_BASE_URL');
      console.log('     - AC_API_KEY');
      console.log('  5. Redeploy the Railway app');
    }

    process.exit(1);
  }

  // Test 2: Get custom fields (this was failing in the log)
  console.log('Test 2: Fetching custom fields...');
  try {
    const response = await client.get('/api/3/fields', { params: { limit: 200 } });
    const fields = response.data.fields || [];
    console.log('✅ SUCCESS: Can fetch custom fields');
    console.log('  Total fields:', fields.length);

    // Look for click ID fields
    const gclidField = fields.find(f => f.title?.toLowerCase() === 'gclid');
    const wbraidField = fields.find(f => f.title?.toLowerCase() === 'wbraid');
    const gbraidField = fields.find(f => f.title?.toLowerCase() === 'gbraid');
    const txnIdField = fields.find(f => f.title?.toLowerCase() === 'transaction_id' || f.title?.toLowerCase() === 'transactionid');

    console.log('  Click ID Fields:');
    console.log('    gclid:', gclidField ? `Field ID ${gclidField.id} ✅` : 'NOT FOUND ❌');
    console.log('    wbraid:', wbraidField ? `Field ID ${wbraidField.id} ✅` : 'NOT FOUND ❌');
    console.log('    gbraid:', gbraidField ? `Field ID ${gbraidField.id} ✅` : 'NOT FOUND ❌');
    console.log('    transaction_id:', txnIdField ? `Field ID ${txnIdField.id} ✅` : 'NOT FOUND ❌');
    console.log('');
  } catch (error) {
    console.error('❌ FAILED: Cannot fetch custom fields');
    console.error('  Status:', error.response?.status || 'No response');
    console.error('  Message:', error.message);
    console.log('');
  }

  // Test 3: Get contacts from list
  if (listId) {
    console.log(`Test 3: Fetching contacts from list ${listId}...`);
    try {
      const response = await client.get('/api/3/contacts', {
        params: {
          listid: listId,
          limit: 5,
        },
      });
      const contacts = response.data.contacts || [];
      console.log('✅ SUCCESS: Can fetch contacts from list');
      console.log('  Sample contacts:', contacts.length);
      console.log('  Sample emails:', contacts.map(c => c.email).join(', '));
      console.log('');
    } catch (error) {
      console.error('❌ FAILED: Cannot fetch contacts from list');
      console.error('  Status:', error.response?.status || 'No response');
      console.error('  Message:', error.message);
      console.log('');
    }
  }

  console.log('========================================');
  console.log('All tests completed!');
  console.log('========================================');
}

testAuth().catch(error => {
  console.error('Unexpected error:', error);
  process.exit(1);
});

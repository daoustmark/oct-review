#!/usr/bin/env node
require('dotenv').config();
const axios = require('axios');

async function checkFields() {
  console.log('Checking ActiveCampaign for GCLID/WBRAID/GBRAID fields...\n');

  // Get all custom fields
  const fieldsResponse = await axios.get(`${process.env.AC_BASE_URL}/api/3/fields`, {
    headers: {
      'Api-Token': process.env.AC_API_KEY
    }
  });

  console.log('Total custom fields:', fieldsResponse.data.fields.length);
  console.log('\nSearching for GCLID/WBRAID/GBRAID fields...\n');

  const gclid = fieldsResponse.data.fields.find(f => f.title.toLowerCase().includes('gclid'));
  const wbraid = fieldsResponse.data.fields.find(f => f.title.toLowerCase().includes('wbraid'));
  const gbraid = fieldsResponse.data.fields.find(f => f.title.toLowerCase().includes('gbraid'));

  if (gclid) {
    console.log('✅ GCLID field found:', gclid);
  } else {
    console.log('❌ NO GCLID field found');
  }

  if (wbraid) {
    console.log('✅ WBRAID field found:', wbraid);
  } else {
    console.log('❌ NO WBRAID field found');
  }

  if (gbraid) {
    console.log('✅ GBRAID field found:', gbraid);
  } else {
    console.log('❌ NO GBRAID field found');
  }

  console.log('\n' + '='.repeat(60));
  console.log('CONCLUSION:');
  console.log('='.repeat(60));

  if (!gclid && !wbraid && !gbraid) {
    console.log('\n🚨 CRITICAL: No click ID fields exist in ActiveCampaign!');
    console.log('\nThis explains why we have 0% GCLID/WBRAID/GBRAID coverage.');
    console.log('\nRequired actions:');
    console.log('  1. Create custom fields in ActiveCampaign:');
    console.log('     - GCLID (text field)');
    console.log('     - WBRAID (text field)');
    console.log('     - GBRAID (text field)');
    console.log('  2. Update buy form to capture these values from URL');
    console.log('  3. Map form fields to ActiveCampaign custom fields');
    console.log('  4. Test with a new conversion');
  }

  console.log('\n\nAll custom fields in ActiveCampaign:');
  fieldsResponse.data.fields.forEach(field => {
    console.log('  ' + String(field.id).padStart(3) + ': ' + field.title);
  });
}

checkFields().catch(err => {
  console.error('Error:', err.message);
  if (err.response) {
    console.error('Response:', JSON.stringify(err.response.data, null, 2));
  }
});

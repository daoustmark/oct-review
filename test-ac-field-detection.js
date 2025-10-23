#!/usr/bin/env node
require('dotenv').config();
const axios = require('axios');

async function testFieldDetection() {
  console.log('Testing ActiveCampaign field value detection...\n');

  // Fetch contact 251403 (IRENE) who we know has gbraid/wbraid
  console.log('Fetching contact 251403 (IRENE)...\n');

  const response = await axios.get(`${process.env.AC_BASE_URL}/api/3/contacts/251403`, {
    headers: {
      'Api-Token': process.env.AC_API_KEY
    }
  });

  const contact = response.data.contact;
  console.log('Contact email:', contact.email);
  console.log('Contact ID:', contact.id);

  console.log('\nfieldValues structure:');
  console.log('Type:', Array.isArray(contact.fieldValues) ? 'Array' : typeof contact.fieldValues);
  console.log('Length/Keys:', Array.isArray(contact.fieldValues) ? contact.fieldValues.length : Object.keys(contact.fieldValues || {}).length);
  console.log('Sample:', JSON.stringify(contact.fieldValues.slice ? contact.fieldValues.slice(0, 3) : contact.fieldValues, null, 2));

  // Also check if fieldValues are in the response root
  if (response.data.fieldValues) {
    console.log('\n\nfieldValues at response root:');
    console.log('Count:', response.data.fieldValues.length);
    console.log('Sample:', JSON.stringify(response.data.fieldValues.slice(0, 3), null, 2));

    // Try to find gclid, gbraid, wbraid
    const fieldValuesArray = response.data.fieldValues;

    const gclidFV = fieldValuesArray.find(fv => fv.field && String(fv.field).toLowerCase().includes('gclid'));
    const gbraidFV = fieldValuesArray.find(fv => fv.field && String(fv.field).toLowerCase().includes('gbraid'));
    const wbraidFV = fieldValuesArray.find(fv => fv.field && String(fv.field).toLowerCase().includes('wbraid'));

    console.log('\n\nSearching for click ID fields:');
    console.log('GCLID:', gclidFV ? JSON.stringify(gclidFV, null, 2) : 'NOT FOUND');
    console.log('GBRAID:', gbraidFV ? JSON.stringify(gbraidFV, null, 2) : 'NOT FOUND');
    console.log('WBRAID:', wbraidFV ? JSON.stringify(wbraidFV, null, 2) : 'NOT FOUND');
  }

  // Now test with the fields endpoint to get field mappings
  console.log('\n\n' + '='.repeat(60));
  console.log('Fetching field definitions to map IDs to names...');
  console.log('='.repeat(60) + '\n');

  const fieldsResponse = await axios.get(`${process.env.AC_BASE_URL}/api/3/fields`, {
    headers: {
      'Api-Token': process.env.AC_API_KEY
    }
  });

  const gclidField = fieldsResponse.data.fields.find(f => f.title.toLowerCase() === 'gclid');
  const gbraidField = fieldsResponse.data.fields.find(f => f.title.toLowerCase() === 'gbraid');
  const wbraidField = fieldsResponse.data.fields.find(f => f.title.toLowerCase() === 'wbraid');

  console.log('Field mappings:');
  console.log('GCLID field:', gclidField ? `ID ${gclidField.id} - "${gclidField.title}"` : 'NOT FOUND');
  console.log('GBRAID field:', gbraidField ? `ID ${gbraidField.id} - "${gbraidField.title}"` : 'NOT FOUND');
  console.log('WBRAID field:', wbraidField ? `ID ${wbraidField.id} - "${wbraidField.title}"` : 'NOT FOUND');

  // Now map the contact's fieldValues (IDs) to actual values
  if (response.data.fieldValues && gclidField) {
    const contactGclidValue = response.data.fieldValues.find(fv => fv.field === String(gclidField.id));
    const contactGbraidValue = response.data.fieldValues.find(fv => fv.field === String(gbraidField.id));
    const contactWbraidValue = response.data.fieldValues.find(fv => fv.field === String(wbraidField.id));

    console.log('\n\nContact 251403 actual values:');
    console.log('GCLID:', contactGclidValue ? contactGclidValue.value : 'NOT SET');
    console.log('GBRAID:', contactGbraidValue ? contactGbraidValue.value : 'NOT SET');
    console.log('WBRAID:', contactWbraidValue ? (contactWbraidValue.value.substring(0, 50) + '...') : 'NOT SET');
  }
}

testFieldDetection().catch(err => {
  console.error('Error:', err.message);
  if (err.response) {
    console.error('Response:', JSON.stringify(err.response.data, null, 2));
  }
});

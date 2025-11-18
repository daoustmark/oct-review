const axios = require('axios');
const logger = require('./logger');

class ActiveCampaignClient {
  constructor() {
    this.baseUrl = process.env.AC_BASE_URL;
    this.apiKey = process.env.AC_API_KEY;
    this.listId = process.env.AC_LIST_ID;

    if (!this.baseUrl || !this.apiKey) {
      throw new Error('ActiveCampaign credentials not configured in .env');
    }

    this.client = axios.create({
      baseURL: this.baseUrl,
      headers: {
        'Api-Token': this.apiKey,
        'Content-Type': 'application/json',
      },
    });

    this.fieldMap = null; // title (lowercase) -> id
  }

  /**
   * Load and cache AC custom fields map (title -> id)
   */
  async loadFieldMap() {
    if (this.fieldMap) return this.fieldMap;
    try {
      const res = await this.client.get('/api/3/fields', { params: { limit: 200 } });
      const map = {};
      for (const f of res.data.fields || []) {
        if (f && f.title) {
          map[f.title.toLowerCase()] = String(f.id);
        }
      }
      this.fieldMap = map;
      logger.info('Loaded ActiveCampaign field map', {
        fields_known: ['gclid', 'wbraid', 'gbraid', 'ads_txn_id'].map(k => ({ k, id: map[k] || 'not_found' })),
      });
      return map;
    } catch (err) {
      logger.warn('Failed to load AC fields; falling back to hardcoded IDs', { error: err.message });
      this.fieldMap = {};
      return this.fieldMap;
    }
  }

  /**
   * Get custom field values for a contact
   * @param {string} contactId
   * @returns {Object} Map of field name -> value
   */
  async getContactFieldValues(contactId) {
    try {
      const response = await this.client.get(`/api/3/contacts/${contactId}/fieldValues`);
      const fieldValues = {};

      for (const fv of response.data.fieldValues || []) {
        // Get the field details to find the field name
        const fieldResponse = await this.client.get(`/api/3/fields/${fv.field}`);
        const fieldName = fieldResponse.data.field?.title || fv.field;
        fieldValues[fieldName] = fv.value;
      }

      return fieldValues;
    } catch (error) {
      logger.debug(`Failed to fetch field values for contact ${contactId}`, {
        error: error.message
      });
      return {};
    }
  }

  /**
   * Fetch all contacts from a specific list
   * @param {number} limit - Limit for testing (0 = no limit)
   * @returns {Array} Array of contact objects with email, date_added, and gclid
   */
  async fetchBuyerContacts(limit = 0) {
    try {
      logger.info('Fetching buyer contacts from ActiveCampaign', {
        listId: this.listId,
        limit: limit || 'no limit'
      });

      if (!this.listId) {
        throw new Error('AC_LIST_ID not configured in .env. Please set the PPC buyer list ID.');
      }

      // Fetch contacts using the listid parameter (the CORRECT way per AC API docs)
      const buyers = [];
      let offset = 0;
      const batchSize = 100;
      let totalFetched = 0;

      // Calculate 90 days ago for attribution window filtering
      const now = new Date();
      const ninetyDaysAgo = new Date(now.getTime() - (90 * 24 * 60 * 60 * 1000));
      const createdAfter = ninetyDaysAgo.toISOString().split('T')[0]; // Format: YYYY-MM-DD

      logger.info('Fetching contacts from list using listid parameter...', {
        created_after: createdAfter,
        attribution_window: '90 days'
      });

      // Ensure we know field IDs
      const fields = await this.loadFieldMap();
      const gclidId = fields['gclid'] || '59';
      const gbraidId = fields['gbraid'] || '64';
      const wbraidId = fields['wbraid'] || '66';
      const adsTxnIdFieldId = fields['ads_txn_id'] || '73';

      while (true) {
        const response = await this.client.get('/api/3/contacts', {
          params: {
            listid: this.listId,
            status: 1, // Active contacts only
            limit: batchSize,
            offset: offset,
            include: 'fieldValues', // Include custom fields for GCLID
            'filters[created_after]': createdAfter, // Only fetch contacts within 90-day window
          },
        });

        const contacts = response.data.contacts || [];
        const allFieldValues = response.data.fieldValues || [];

        if (contacts.length === 0) {
          break;
        }

        // Process each contact
        for (const contact of contacts) {
          // Extract click identifiers and transaction ID from fieldValues if they exist
          let gclid = null;
          let wbraid = null;
          let gbraid = null;
          let ads_txn_id = null;

          // Get fieldValues for this specific contact
          // fieldValues are at response.data.fieldValues, not on the contact object
          const contactFieldValues = allFieldValues.filter(fv => fv.contact === contact.id);

          if (contactFieldValues.length > 0) {
            // Extract GCLID
            const gclidField = contactFieldValues.find(fv => fv.field === gclidId);
            if (gclidField && gclidField.value && gclidField.value !== 'NONE') {
              gclid = gclidField.value;
            }

            // Extract GBRAID - iOS app-to-web conversions
            const gbraidField = contactFieldValues.find(fv => fv.field === gbraidId);
            if (gbraidField && gbraidField.value && gbraidField.value !== 'NONE') {
              gbraid = gbraidField.value;
            }

            // Extract WBRAID - iOS Safari web conversions
            const wbraidField = contactFieldValues.find(fv => fv.field === wbraidId);
            if (wbraidField && wbraidField.value && wbraidField.value !== 'NONE') {
              wbraid = wbraidField.value;
            }

            // Extract Ads Transaction ID
            const adsTxnIdField = contactFieldValues.find(fv => fv.field === adsTxnIdFieldId);
            if (adsTxnIdField && adsTxnIdField.value &&
                adsTxnIdField.value !== 'NONE' &&
                adsTxnIdField.value.toLowerCase() !== 'none' &&
                adsTxnIdField.value.trim() !== '') {
              ads_txn_id = adsTxnIdField.value;
            }
          }

          buyers.push({
            email: contact.email,
            date_added: contact.cdate,
            ac_contact_id: contact.id,
            gclid: gclid,
            wbraid: wbraid,
            gbraid: gbraid,
            ads_txn_id: ads_txn_id,
          });

          totalFetched++;

          // Progress logging every 100 contacts
          if (totalFetched % 100 === 0) {
            logger.info(`Fetching progress: ${totalFetched} contacts retrieved...`);
          }

          // Stop if we've reached the test limit
          if (limit > 0 && buyers.length >= limit) {
            const stats = {
              with_gclid: buyers.filter(b => b.gclid).length,
              with_wbraid: buyers.filter(b => b.wbraid).length,
              with_gbraid: buyers.filter(b => b.gbraid).length,
              with_any_id: buyers.filter(b => b.gclid || b.wbraid || b.gbraid).length,
              with_ads_txn_id: buyers.filter(b => b.ads_txn_id).length,
            };
            logger.info(`Reached test limit of ${limit} buyers`, stats);
            return buyers;
          }
        }

        offset += batchSize;

        // Safety check - if we get less than batch size, we're done
        if (contacts.length < batchSize) {
          break;
        }
      }

      const gclidCount = buyers.filter(b => b.gclid).length;
      const wbraidCount = buyers.filter(b => b.wbraid).length;
      const gbraidCount = buyers.filter(b => b.gbraid).length;
      const anyIdCount = buyers.filter(b => b.gclid || b.wbraid || b.gbraid).length;
      const adsTxnIdCount = buyers.filter(b => b.ads_txn_id).length;

      logger.info(`Fetched ${buyers.length} total buyer contacts from list ${this.listId}`, {
        with_gclid: gclidCount,
        with_wbraid: wbraidCount,
        with_gbraid: gbraidCount,
        with_any_click_id: anyIdCount,
        with_ads_txn_id: adsTxnIdCount,
        email_only: buyers.length - anyIdCount,
        sample_emails: buyers.slice(0, 3).map(b => b.email),
      });

      return buyers;

    } catch (error) {
      logger.error('Failed to fetch ActiveCampaign contacts', {
        error: error.message,
        response: error.response?.data,
      });
      throw error;
    }
  }

  /**
   * Get a specific contact by email
   * @param {string} email
   * @returns {Object|null}
   */
  async getContactByEmail(email) {
    try {
      const response = await this.client.get('/api/3/contacts', {
        params: {
          email: email,
        },
      });

      const contacts = response.data.contacts || [];
      return contacts.length > 0 ? contacts[0] : null;

    } catch (error) {
      logger.error('Failed to fetch contact by email', {
        email,
        error: error.message
      });
      return null;
    }
  }
}

module.exports = ActiveCampaignClient;

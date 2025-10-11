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

      const buyers = [];
      let offset = 0;
      const batchSize = 100;
      let totalFetched = 0;

      // CORRECT APPROACH: Use contactLists endpoint to get actual list members
      // The filters[lists] parameter does NOT work in AC API v3
      logger.info('Fetching contactList records from ActiveCampaign...');

      while (true) {
        // Step 1: Get contactList records for this list
        const listResponse = await this.client.get('/api/3/contactLists', {
          params: {
            'filters[list]': this.listId,
            'filters[status]': 1, // Only active subscribers (status=1)
            limit: batchSize,
            offset: offset,
          },
        });

        const contactListRecords = listResponse.data.contactLists || [];

        if (contactListRecords.length === 0) {
          break;
        }

        // Step 2: For each contactList record, fetch the full contact with fieldValues
        for (const record of contactListRecords) {
          const contactId = record.contact;

          // Rate limiting: Wait 100ms between requests to avoid 403
          // ActiveCampaign allows ~60-120 calls/minute, so 100ms = max 600/min (safe)
          await new Promise(resolve => setTimeout(resolve, 100));

          // Fetch contact details with fieldValues
          const contactResponse = await this.client.get(`/api/3/contacts/${contactId}`, {
            params: {
              include: 'fieldValues',
            },
          });

          const contact = contactResponse.data.contact;
          if (!contact) continue;

        // Transform contact to our format

          // Extract gclid from fieldValues if it exists
          let gclid = null;

          // Check if contact has fieldValues with gclid
          if (contact.fieldValues && Array.isArray(contact.fieldValues)) {
            // Look for gclid in the fieldValues array
            const gclidField = contact.fieldValues.find(fv =>
              fv.field && (
                fv.field.toLowerCase().includes('gclid') ||
                fv.value?.match(/^Gclid[A-Za-z0-9_-]+$/) // gclid format
              )
            );

            if (gclidField && gclidField.value) {
              gclid = gclidField.value;
            }
          }

          buyers.push({
            email: contact.email,
            date_added: contact.cdate, // Created date in ISO format
            ac_contact_id: contact.id,
            gclid: gclid, // Will be null if not found
          });

          totalFetched++;

          // Progress logging every 100 contacts
          if (totalFetched % 100 === 0) {
            logger.info(`Fetching progress: ${totalFetched} contacts retrieved...`);
          }

          // Stop if we've reached the test limit
          if (limit > 0 && buyers.length >= limit) {
            logger.info(`Reached test limit of ${limit} buyers`, {
              with_gclid: buyers.filter(b => b.gclid).length,
            });
            return buyers;
          }
        }

        logger.debug(`Fetched ${contactListRecords.length} contactList records (offset: ${offset})`);
        offset += batchSize;

        // Safety check - if we get less than batch size, we're done
        if (contactListRecords.length < batchSize) {
          break;
        }
      }

      const gclidCount = buyers.filter(b => b.gclid).length;
      logger.info(`Fetched ${buyers.length} total buyer contacts from list ${this.listId}`, {
        with_gclid: gclidCount,
        without_gclid: buyers.length - gclidCount,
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

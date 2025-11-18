/**
 * LeadPages GCLID Capture Script
 *
 * PURPOSE: Capture Google Ads click IDs (GCLID, WBRAID, GBRAID) from URL
 * parameters and store them in cookies before any redirects happen.
 *
 * USAGE: Add this script to LeadPages account-level Scripts section
 * with "Load in: Head" and "Fire on: All pages"
 *
 * This script runs BEFORE the page redirect, ensuring click IDs are preserved.
 */

(function() {
  'use strict';

  // Configuration
  const COOKIE_EXPIRY_DAYS = 90; // Match Google Ads attribution window
  const CLICK_ID_PARAMS = ['gclid', 'wbraid', 'gbraid'];

  /**
   * Get URL parameter by name
   */
  function getUrlParam(name) {
    try {
      const url = new URL(window.location.href);
      return url.searchParams.get(name);
    } catch (e) {
      // Fallback for older browsers
      const match = window.location.search.match(new RegExp('[?&]' + name + '=([^&]*)'));
      return match ? decodeURIComponent(match[1]) : null;
    }
  }

  /**
   * Set cookie with proper security settings
   */
  function setCookie(name, value, days) {
    const expires = new Date();
    expires.setTime(expires.getTime() + (days * 24 * 60 * 60 * 1000));

    // Use SameSite=Lax for cross-site tracking compatibility
    // Secure flag requires HTTPS
    const cookieString = name + '=' + encodeURIComponent(value) +
                        '; expires=' + expires.toUTCString() +
                        '; path=/' +
                        '; SameSite=Lax' +
                        (window.location.protocol === 'https:' ? '; Secure' : '');

    document.cookie = cookieString;

    console.log('[GCLID Capture] Set cookie:', name + '=' + value);
  }

  /**
   * Get cookie value by name
   */
  function getCookie(name) {
    const match = document.cookie.match(new RegExp('(^|;\\s*)' + name + '=([^;]*)'));
    return match ? decodeURIComponent(match[2]) : null;
  }

  /**
   * Capture click IDs from URL and store in cookies
   */
  function captureClickIds() {
    let captured = false;

    CLICK_ID_PARAMS.forEach(function(param) {
      const value = getUrlParam(param);

      if (value) {
        // Store with timestamp for debugging
        const cookieName = 'ql_' + param;
        const timestamp = Math.floor(Date.now() / 1000);
        const cookieValue = timestamp + '.' + value;

        setCookie(cookieName, cookieValue, COOKIE_EXPIRY_DAYS);
        captured = true;

        console.log('[GCLID Capture] Captured ' + param + ':', value);
      }
    });

    if (captured) {
      console.log('[GCLID Capture] Successfully captured click IDs');
    }
  }

  /**
   * Populate form fields with click IDs
   * Looks for hidden fields by name/id/label
   */
  function populateFormFields() {
    // Wait for DOM to be ready
    function fillForms() {
      const forms = document.querySelectorAll('form');

      if (forms.length === 0) {
        console.log('[GCLID Capture] No forms found yet, will retry on DOMContentLoaded');
        return;
      }

      console.log('[GCLID Capture] Found ' + forms.length + ' form(s), populating fields...');

      forms.forEach(function(form, formIndex) {
        CLICK_ID_PARAMS.forEach(function(param) {
          const cookieValue = getCookie('ql_' + param);

          if (!cookieValue) return;

          // Extract actual click ID (remove timestamp prefix)
          const clickId = cookieValue.split('.').slice(1).join('.');

          if (!clickId) return;

          // Try to find existing field (by name, id, or data attribute)
          let field = form.querySelector('[name="' + param + '"]') ||
                     form.querySelector('[name="' + param.toUpperCase() + '"]') ||
                     form.querySelector('#' + param) ||
                     form.querySelector('[data-field="' + param + '"]');

          if (field) {
            field.value = clickId;
            console.log('[GCLID Capture] Populated existing field in form ' + formIndex + ':', param + '=' + clickId);
          } else {
            // Create hidden field if it doesn't exist
            field = document.createElement('input');
            field.type = 'hidden';
            field.name = param;
            field.value = clickId;
            form.appendChild(field);
            console.log('[GCLID Capture] Created hidden field in form ' + formIndex + ':', param + '=' + clickId);
          }
        });
      });
    }

    // Try immediately
    fillForms();

    // Also try after DOM loads (for dynamically loaded forms)
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fillForms);
    }

    // Also try after a short delay (for LeadPages dynamic form loading)
    setTimeout(fillForms, 500);
    setTimeout(fillForms, 1500);
  }

  // Execute immediately on script load
  console.log('[GCLID Capture] Script loaded, capturing click IDs...');
  captureClickIds();
  populateFormFields();

})();

/**
 * LeadPages GCLID Capture Script (ES5 Compatible)
 *
 * PURPOSE: Capture Google Ads click IDs (GCLID, WBRAID, GBRAID) from URL
 * parameters and store them in cookies before any redirects happen.
 *
 * USAGE: Add this script to LeadPages account-level Scripts section
 * with "Load in: Head" and "Fire on: All pages"
 *
 * ES5 compatible - no const, let, arrow functions, or template literals
 */

(function() {
  var COOKIE_EXPIRY_DAYS = 90;
  var CLICK_ID_PARAMS = ['gclid', 'wbraid', 'gbraid'];

  function getUrlParam(name) {
    try {
      var url = window.location.href;
      var params = url.split('?')[1];
      if (!params) return null;

      var pairs = params.split('&');
      for (var i = 0; i < pairs.length; i++) {
        var pair = pairs[i].split('=');
        if (pair[0] === name) {
          return decodeURIComponent(pair[1] || '');
        }
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function setCookie(name, value, days) {
    var expires = new Date();
    expires.setTime(expires.getTime() + (days * 24 * 60 * 60 * 1000));

    var cookieString = name + '=' + encodeURIComponent(value) +
                      '; expires=' + expires.toUTCString() +
                      '; path=/' +
                      '; SameSite=Lax' +
                      (window.location.protocol === 'https:' ? '; Secure' : '');

    document.cookie = cookieString;

    if (window.console && window.console.log) {
      console.log('[GCLID] Set cookie: ' + name + '=' + value);
    }
  }

  function getCookie(name) {
    var match = document.cookie.match(new RegExp('(^|;\\s*)' + name + '=([^;]*)'));
    return match ? decodeURIComponent(match[2]) : null;
  }

  function captureClickIds() {
    var captured = false;

    for (var i = 0; i < CLICK_ID_PARAMS.length; i++) {
      var param = CLICK_ID_PARAMS[i];
      var value = getUrlParam(param);

      if (value) {
        var cookieName = 'ql_' + param;
        var timestamp = Math.floor(Date.now() / 1000);
        var cookieValue = timestamp + '.' + value;

        setCookie(cookieName, cookieValue, COOKIE_EXPIRY_DAYS);
        captured = true;

        if (window.console && window.console.log) {
          console.log('[GCLID] Captured ' + param + ': ' + value);
        }
      }
    }

    if (captured && window.console && window.console.log) {
      console.log('[GCLID] Successfully captured click IDs');
    }
  }

  function fillForms() {
    var forms = document.querySelectorAll('form');

    if (forms.length === 0) {
      if (window.console && window.console.log) {
        console.log('[GCLID] No forms found yet');
      }
      return;
    }

    if (window.console && window.console.log) {
      console.log('[GCLID] Found ' + forms.length + ' form(s)');
    }

    for (var i = 0; i < forms.length; i++) {
      var form = forms[i];

      for (var j = 0; j < CLICK_ID_PARAMS.length; j++) {
        var param = CLICK_ID_PARAMS[j];
        var cookieValue = getCookie('ql_' + param);

        if (!cookieValue) continue;

        var parts = cookieValue.split('.');
        var clickId = parts.slice(1).join('.');

        if (!clickId) continue;

        var field = form.querySelector('[name="' + param + '"]') ||
                   form.querySelector('[name="' + param.toUpperCase() + '"]') ||
                   form.querySelector('#' + param);

        if (field) {
          field.value = clickId;
          if (window.console && window.console.log) {
            console.log('[GCLID] Populated field: ' + param + '=' + clickId);
          }
        } else {
          field = document.createElement('input');
          field.type = 'hidden';
          field.name = param;
          field.value = clickId;
          form.appendChild(field);
          if (window.console && window.console.log) {
            console.log('[GCLID] Created field: ' + param + '=' + clickId);
          }
        }
      }
    }
  }

  function populateFormFields() {
    fillForms();

    if (document.readyState === 'loading') {
      if (document.addEventListener) {
        document.addEventListener('DOMContentLoaded', fillForms);
      } else if (document.attachEvent) {
        document.attachEvent('onreadystatechange', function() {
          if (document.readyState === 'complete') fillForms();
        });
      }
    }

    setTimeout(fillForms, 500);
    setTimeout(fillForms, 1500);
  }

  if (window.console && window.console.log) {
    console.log('[GCLID] Script loaded');
  }

  captureClickIds();
  populateFormFields();

})();

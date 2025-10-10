const logger = require('./logger');

/**
 * Calculate days between two dates
 * @param {Date|string} startDate
 * @param {Date|string} endDate
 * @returns {number}
 */
function getDaysBetween(startDate, endDate) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  const diffTime = Math.abs(end - start);
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays;
}

/**
 * Calculate conversion value based on buyer activity
 *
 * Logic:
 * 1. LOI submission: $2,000 (highest priority, overrides everything)
 * 2. Inquiry tiers (if no LOI):
 *    - 1 inquiry: $10
 *    - 2-5 inquiries: $150
 *    - 6-10 inquiries: $400 (5% conversion rate)
 *    - 11-20 inquiries: $800 (9.5% conversion rate)
 *    - 21+ inquiries: $1,200 (14-28% conversion rate)
 * 3. No activity after 30 days: $0.01 (dead lead)
 * 4. Base conversion (still in window, no activity): $50
 *
 * @param {Object} buyer - Buyer object with activity data
 * @returns {number} Conversion value in USD
 */
function calculateConversionValue(buyer) {
  const now = new Date();
  const dateAdded = new Date(buyer.date_added);
  const daysSinceAdded = getDaysBetween(dateAdded, now);

  // Check for LOI first (highest priority)
  if (buyer.has_loi && buyer.loi_date) {
    logger.debug(`Buyer ${buyer.email}: LOI detected, assigning $2,000`, {
      loi_date: buyer.loi_date,
      days_since_added: daysSinceAdded,
    });
    return 2000;
  }

  // Count inquiries within 90 days
  const inquiryCount = buyer.inquiry_count || 0;

  // Dead lead check (30+ days, no inquiries)
  if (daysSinceAdded >= 30 && inquiryCount === 0) {
    logger.debug(`Buyer ${buyer.email}: Dead lead (30+ days, no inquiries), assigning $0.01`, {
      days_since_added: daysSinceAdded,
    });
    return 0.01;
  }

  // Still in initial window (< 30 days), no inquiries yet
  if (daysSinceAdded < 30 && inquiryCount === 0) {
    logger.debug(`Buyer ${buyer.email}: In initial window (< 30 days), no inquiries yet, keeping base $50`, {
      days_since_added: daysSinceAdded,
    });
    return 50;
  }

  // Inquiry-based tiers
  let value = 50; // Default fallback

  if (inquiryCount === 1) {
    value = 10;
  } else if (inquiryCount >= 2 && inquiryCount <= 5) {
    value = 150;
  } else if (inquiryCount >= 6 && inquiryCount <= 10) {
    value = 400;
  } else if (inquiryCount >= 11 && inquiryCount <= 20) {
    value = 800;
  } else if (inquiryCount >= 21) {
    value = 1200;
  }

  logger.debug(`Buyer ${buyer.email}: ${inquiryCount} inquiries, assigning $${value}`, {
    inquiry_count: inquiryCount,
    days_since_added: daysSinceAdded,
  });

  return value;
}

/**
 * Calculate conversion values for multiple buyers
 * @param {Array} buyers - Array of enriched buyer objects
 * @returns {Array} Buyers with calculated conversion_value field
 */
function calculateConversionValues(buyers) {
  logger.info(`Calculating conversion values for ${buyers.length} buyers`);

  const results = buyers.map(buyer => ({
    ...buyer,
    conversion_value: calculateConversionValue(buyer),
  }));

  // Log summary statistics
  const stats = {
    total: results.length,
    with_loi: results.filter(b => b.conversion_value === 2000).length,
    dead_leads: results.filter(b => b.conversion_value === 0.01).length,
    high_value: results.filter(b => b.conversion_value >= 400).length,
    medium_value: results.filter(b => b.conversion_value >= 150 && b.conversion_value < 400).length,
    low_value: results.filter(b => b.conversion_value < 150 && b.conversion_value > 0.01).length,
  };

  logger.info('Conversion value calculation complete', stats);

  return results;
}

module.exports = {
  calculateConversionValue,
  calculateConversionValues,
  getDaysBetween,
};

/*
 * MagicBricks search-results adapter.
 * Selectors are listed most-specific first; the first one that matches wins.
 * If MagicBricks changes its markup, update the lists below.
 */
(function (root) {
  'use strict';
  const ReMap = root.ReMap = root.ReMap || {};
  ReMap.sites = ReMap.sites || {};

  ReMap.sites.magicbricks = {
    name: 'MagicBricks',
    match: host => /(^|\.)magicbricks\.com$/i.test(host),
    cards: [
      '.mb-srp__card',
      '[class*="mb-srp__card"][id^="cardid"]',
      '.m-srp-card',
      '.flex.relative.clearfix.m-srp-card__container',
      '[class*="srp-card"]'
    ],
    fields: {
      // "3 BHK Flat for Sale in Sector 62, Noida"
      title: ['.mb-srp__card--title', 'h2', '.m-srp-card__title', '[class*="card--title"]'],
      // Society / project name and its locality line
      location: [
        '.mb-srp__card__society--name',
        '.mb-srp__card__ads--locality',
        '[class*="card__society"]',
        '.m-srp-card__heading',
        '[class*="locality"]'
      ],
      price: ['.mb-srp__card__price--amount', '[class*="price--amount"]', '.m-srp-card__price', '[class*="price"]'],
      description: ['.mb-srp__card--desc--text', '[class*="desc--text"]', '.m-srp-card__description', '[class*="desc"]'],
      link: ['a[href*="propertyDetails"]', 'a[href*="/propertydetail"]', 'a.mb-srp__card__society--name', 'a[href]']
    },
    // MagicBricks puts the target URL in data attributes on some cards.
    linkAttributes: ['data-url', 'data-href']
  };
})(globalThis);

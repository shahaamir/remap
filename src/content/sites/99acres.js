/*
 * 99acres search-results adapter.
 * 99acres uses CSS-module class names with hashed suffixes
 * (e.g. "tupleNew__tupleWrap__a1b2c"), so selectors match on prefixes.
 * If 99acres changes its markup, update the lists below.
 */
(function (root) {
  'use strict';
  const ReMap = root.ReMap = root.ReMap || {};
  ReMap.sites = ReMap.sites || {};

  ReMap.sites['99acres'] = {
    name: '99acres',
    match: host => /(^|\.)99acres\.com$/i.test(host),
    cards: [
      '[class*="tupleNew__tupleWrap"]',
      '[class*="tupleNew__outerTupleWrap"]',
      '[class*="srpTuple__tupleDetails"]',
      '[class*="projectTuple__tupleWrap"]',
      '[class*="PseudoTupleRevamp__tupleWrap"]',
      '[data-label="SEARCH"] > div',
      'section[class*="tuple"]'
    ],
    fields: {
      // "3 BHK Flat in Wakad, Pune"
      title: [
        '[class*="tupleNew__propType"]',
        '[class*="tupleNew__propertyHeading"]',
        '[class*="srpTuple__propertyHeading"]',
        '[class*="projectTuple__subHeadingWrap"]',
        'h2',
        'h3'
      ],
      location: [
        '[class*="tupleNew__locationName"]',
        '[class*="tupleNew__headingNrera"]',
        '[class*="srpTuple__subtitle"]',
        '[class*="projectTuple__projectName"]',
        '[class*="locationName"]',
        '[class*="location"]'
      ],
      price: ['[class*="tupleNew__priceValWrap"]', '[class*="srpTuple__price"]', '[class*="configurationCards__srpPriceHeading"]', '[class*="price"]'],
      description: ['[class*="tupleNew__descText"]', '[class*="srpTuple__description"]', '[class*="tupleNew__desc"]', '[class*="desc"]'],
      link: ['a[class*="tupleNew__propertyHeading"]', 'a[href*="spid-"]', 'a[href*="npxid-"]', 'a[href]']
    },
    linkAttributes: []
  };
})(globalThis);

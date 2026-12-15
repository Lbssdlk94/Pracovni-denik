module.exports = {
  ci: {
    collect: {
      numberOfRuns: 3,
      settings: {
        onlyCategories: ['performance', 'accessibility'],
        chromeFlags: '--no-sandbox --disable-dev-shm-usage',
        blockedUrlPatterns: ['https://*'],
      },
    },
    assert: {
      assertions: {
        'categories:performance': ['warn', {minScore: 0.85, aggregationMethod: 'median'}],
        'categories:accessibility': ['warn', {minScore: 0.90, aggregationMethod: 'median'}],
        'largest-contentful-paint': ['error', {maxNumericValue: 4500, aggregationMethod: 'median'}],
        'cumulative-layout-shift': ['warn', {maxNumericValue: 0.15}],
        'total-byte-weight': ['error', {maxNumericValue: 800000}],
        'resource-summary:script:size': ['error', {maxNumericValue: 530000}],
      },
    },
  },
};

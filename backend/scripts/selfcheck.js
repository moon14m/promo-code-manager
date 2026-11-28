const assert = require('assert');
const campaignRules = require('../services/campaign-code/rules');
const validation = require('../services/validation/rules');
const analytics = require('../services/reporting/analytics');

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (error) {
    console.error(`  FAIL ${name}: ${error.message}`);
    process.exitCode = 1;
  }
}

const campaign = { campaignId: 'c1', name: 'Summer', status: 'active', startDate: '2026-06-01', endDate: '2026-06-30', budget: 1000 };
const code = {
  code: 'SAVE20', campaignId: 'c1', discountType: 'percentage', discountValue: 20, maxDiscount: null,
  minOrder: 100, maxUses: 5, usedCount: 0, validFrom: '2026-06-01', validTo: '2026-06-30', status: 'active'
};

console.log('Campaign & Code rules');
check('valid campaign passes', () => assert.strictEqual(campaignRules.validateCampaign({ name: 'Summer', startDate: '2026-06-01', endDate: '2026-06-30', budget: 500 }), null));
check('end before start is refused', () => assert.match(campaignRules.validateCampaign({ name: 'Summer', startDate: '2026-06-30', endDate: '2026-06-01', budget: 500 }), /End date/));
check('impossible date is refused', () => assert.match(campaignRules.validateCampaign({ name: 'Summer', startDate: '2026-02-30', endDate: '2026-03-01', budget: 500 }), /real calendar date/));
check('archived is final', () => assert.strictEqual(campaignRules.canChangeStatus('archived', 'active'), false));
check('paused can resume', () => assert.strictEqual(campaignRules.canChangeStatus('paused', 'active'), true));
check('percentage over 100 is refused', () => assert.match(campaignRules.validateCodeRules({ ...code, discountValue: 120 }, campaign), /between 1 and 100/));
check('code dates outside campaign are refused', () => assert.match(campaignRules.validateCodeRules({ ...code, validTo: '2026-07-15' }, campaign), /inside the campaign dates/));
check('fixed code cannot have a cap', () => assert.match(campaignRules.validateCodeRules({ ...code, discountType: 'fixed', maxDiscount: 10 }, campaign), /only applies/));
check('generated code has prefix and 6 characters', () => assert.match(campaignRules.generateCode('SUM'), /^SUM-[A-HJ-NP-Z2-9]{6}$/));

console.log('Validation rules');
check('good code is accepted', () => assert.strictEqual(validation.findRejection(code, campaign, 500, '2026-06-10'), null));
check('unknown code', () => assert.strictEqual(validation.findRejection(null, null, 500, '2026-06-10'), 'CODE_NOT_FOUND'));
check('disabled code', () => assert.strictEqual(validation.findRejection({ ...code, status: 'disabled' }, campaign, 500, '2026-06-10'), 'CODE_DISABLED'));
check('paused campaign', () => assert.strictEqual(validation.findRejection(code, { ...campaign, status: 'paused' }, 500, '2026-06-10'), 'CAMPAIGN_INACTIVE'));
check('before valid from', () => assert.strictEqual(validation.findRejection(code, campaign, 500, '2026-05-31'), 'NOT_YET_VALID'));
check('after valid to', () => assert.strictEqual(validation.findRejection(code, campaign, 500, '2026-07-01'), 'EXPIRED'));
check('limit reached', () => assert.strictEqual(validation.findRejection({ ...code, usedCount: 5 }, campaign, 500, '2026-06-10'), 'USAGE_LIMIT_REACHED'));
check('below minimum order', () => assert.strictEqual(validation.findRejection(code, campaign, 99.99, '2026-06-10'), 'BELOW_MIN_ORDER'));
check('20% of 500 = 100', () => assert.deepStrictEqual(validation.calculateDiscount(code, 500), { orderTotal: 500, discountAmount: 100, finalTotal: 400 }));
check('percentage is capped', () => assert.strictEqual(validation.calculateDiscount({ ...code, maxDiscount: 30 }, 500).discountAmount, 30));
check('fixed never exceeds total', () => assert.deepStrictEqual(validation.calculateDiscount({ ...code, discountType: 'fixed', discountValue: 50 }, 20), { orderTotal: 20, discountAmount: 20, finalTotal: 0 }));
check('cents are exact (19.99 x 15%)', () => assert.strictEqual(validation.calculateDiscount({ ...code, discountValue: 15 }, 19.99).discountAmount, 3));
check('order id pattern', () => assert.match(validation.validateOrderInput({ code: 'SAVE20', orderTotal: 10, orderId: 'a b' }, true), /Order ID/));

console.log('Reporting analytics');
const redemptions = [
  { campaignId: 'c1', status: 'redeemed', discountAmount: 500, finalTotal: 1500 },
  { campaignId: 'c1', status: 'redeemed', discountAmount: 350, finalTotal: 900 },
  { campaignId: 'c1', status: 'cancelled', discountAmount: 400, finalTotal: 100 }
];
const summary = analytics.summariseBudget(campaign, redemptions, '2026-06-10');
check('spent ignores cancelled', () => assert.strictEqual(summary.spent, 850));
check('used percent', () => assert.strictEqual(summary.usedPercent, 85));
check('80% crossed, 100% not', () => assert.deepStrictEqual(summary.thresholdsCrossed, [80]));
check('daily burn over 10 days', () => assert.strictEqual(summary.dailyBurn, 85));
check('forecast: 150 left at 85/day = 2 days', () => assert.strictEqual(summary.projectedExhaustionDate, '2026-06-12'));
check('busiest window', () => assert.strictEqual(analytics.busiestWindow(['2026-06-01T10:00:00Z', '2026-06-01T10:05:00Z', '2026-06-01T11:00:00Z'], 10).count, 2));

const at = (minute) => `2026-06-10T10:${String(minute).padStart(2, '0')}:00.000Z`;
const attempts = [
  ...[0, 1, 2, 3, 4].map((m) => ({ code: `GUESS${m}`, result: 'rejected', reason: 'CODE_NOT_FOUND', username: 'cashier', at: at(m) })),
  ...[0, 1, 2].map((m) => ({ code: 'OLD10', campaignId: 'c1', result: 'rejected', reason: 'EXPIRED', username: 'cashier', at: at(m) })),
  { code: 'SAVE20', campaignId: 'c1', result: 'accepted', reason: null, username: 'cashier', at: at(9) }
];
const report = analytics.analyseRejections(attempts, '2026-06-10', '2026-06-10');
check('rejection totals', () => assert.deepStrictEqual([report.totalAttempts, report.rejected], [9, 8]));
check('by reason', () => assert.deepStrictEqual(report.byReason, { CODE_NOT_FOUND: 5, EXPIRED: 3 }));
check('guessing flagged', () => assert.ok(report.flags.some((f) => f.type === 'CODE_GUESSING' && f.subject === 'cashier')));
check('expired reuse flagged', () => assert.ok(report.flags.some((f) => f.type === 'EXPIRED_CODE_REUSE' && f.subject === 'OLD10')));
check('csv quotes and blocks formulas', () => assert.strictEqual(analytics.toCsv(['a', 'b'], [{ a: 'x,y', b: '=SUM(1)' }]), 'a,b\r\n"x,y",\'=SUM(1)\r\n'));

console.log(process.exitCode ? 'Some checks FAILED.' : `All ${passed} checks passed.`);

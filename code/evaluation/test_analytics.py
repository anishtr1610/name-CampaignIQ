import unittest
from fractions import Fraction
from analytics import sensitivity, boundary, capacity, aggregate, funnel


class Analytics(unittest.TestCase):
    def test_strict_and_inclusive_limits(self):
        for op, end in zip(("<", "<=", ">", ">="), (1, 2, 3, 2)):
            self.assertEqual(boundary(20,10,op),end)
        self.assertEqual(boundary(17, 90, ">="),16)

    def test_invalid_and_extreme_cohorts(self):
        with self.assertRaises(ValueError):
            sensitivity(0,0,9,"<=")
        self.assertIsNone(sensitivity(10,10,100,"<=")["rate"])
        self.assertEqual(sensitivity(1,16,9,"<=")["margin"],Fraction(11,4))
        self.assertFalse(sensitivity(47,50,94,">=")["passes"])
        self.assertTrue(sensitivity(0,20,5,"<=")["passes"])

    def test_shared_balance_is_not_new_capacity(self):
        def row(ad,amount):
            return dict(d=dict(scope_id="A",ad_id=ad),s=dict(max_spend_usd=90),
                        amount=amount,limit=dict(max_spend_usd=60))
        slots=list(capacity([row("x",60),row("y",20)],{"ads":["x","y"],"balance":8000}))
        self.assertEqual(slots[0][1],dict(scope=10,ad=0,shared=0))
        self.assertEqual(slots[1][1]["shared"],0)

    def test_weighted_counts_and_snapshot_selection(self):
        r=dict(d=dict(delivery_id="d",spend_usd=5),o=dict(count=2),g=dict(numerator=1,denominator=2))
        b=dict(d=dict(delivery_id="b",spend_usd=10),o=dict(count=1),g=dict(numerator=0,denominator=8))
        self.assertEqual(aggregate([r,r,b]),(3,15,1,10))
        events=[dict(stage="funnel",event="starts",reported_on=date,count=count)
                for date,count in [("2026-01-02",None),("2026-01-01",8)]]
        self.assertIsNone(funnel(dict(records=events),"starts")["count"])

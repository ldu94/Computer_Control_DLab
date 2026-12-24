import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time
import unittest
from unittest.mock import patch

import server
from weiyi import translate


def shot():
    return dict(index=0, variables={}, total=100000, frames=[
        dict(start=0, end=100000, out=[dict(type="RWG", port="rwg:1:0", override=False,
            values={"MHz": [100,100,"Hold"], "Amplitude": [.05,.05,"Hold"], "Phase °": [0,0,"Hold"]})])])


class ServiceTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.limits = {"rwg:1:0":{"MHz":[99,100],"max_amp":.05}}
        (self.root/"limits.json").write_text(json.dumps(self.limits))
        context = patch.multiple(server, LOG=self.root/"runs", ROOT=self.root,
                                 live=False, session=None, job={"busy":False})
        context.start()
        self.addCleanup(context.stop)
        self.data = dict(sequence=dict(name="test"),plans=[shot(),shot()])

    def wait(self):
        for _ in range(300):
            status = server.api("status", {})
            if not status["busy"]:
                return status
            time.sleep(.01)
        self.fail("Queue did not stop")

    def test_simulation(self):
        server.api("run", self.data)
        server.api("pause", {})
        time.sleep(.14)
        self.assertEqual(server.job["done"],0)
        server.api("resume", {})
        status = self.wait()
        self.assertEqual(status["done"],2)
        log = server.api("details", status)
        self.assertEqual(log["events"][-1]["event"], "Completed")
        self.assertEqual(log["snapshot"]["order"], [0,0])

    def test_recent_shots(self):
        plans = [dict(shot(), total=500, index=i, count=35, variables={"amp":i/1000})
                 for i in reversed(range(35))]
        server.api("run", dict(self.data, plans=plans))
        result = self.wait()
        self.assertEqual(result["iterations"],35)
        self.assertEqual([e["shot"] for e in result["recent"]], list(range(4,36)))
        self.assertEqual(result["recent"][0]["values"], {"amp":.031})
        self.assertEqual(result["elapsed_us"],500)
        self.assertFalse(result["timing"])

    def test_repeat(self):
        data = dict(self.data, loop=True, plans=[shot()])
        with self.assertRaisesRegex(ValueError, "simulated"):
            server.api("run", dict(data, hardware=True))
        with self.assertRaisesRegex(ValueError, "simulated"):
            server.api("run", dict(self.data, loop=True))
        server.api("run", data)
        try:
            for _ in range(100):
                if server.api("status", {})["done"] >= 2:
                    break
                time.sleep(.01)
            self.assertGreaterEqual(server.api("pause", {})["done"], 2)
            server.api("resume", {})
        finally:
            server.api("abort", {})
        result = self.wait()
        self.assertEqual(result["state"], "Aborted")
        self.assertTrue(server.api("details", result)["snapshot"]["loop"])

    def test_retained_endpoint(self):
        data = dict(self.data, plans=[shot()], retain=True)
        with self.assertRaisesRegex(ValueError, "endpoint"):
            server.api("run",data)
        data["plans"][0]["frames"][0]["step"]="endpoint"
        server.api("run",data)
        try:
            self.wait_holding()
            with self.assertRaises(ValueError):
                server.api("pause",{})
        finally:
            server.api("abort",{})
        self.assertEqual(self.wait()["state"],"Stopped")

    def wait_holding(self):
        for _ in range(100):
            if server.api("status",{})["state"]=="Holding":
                return
            time.sleep(.01)
        self.fail("Hold not active")

    @patch("server.subprocess.run")
    def test_live_hold_stages(self, launch):
        server.live=True
        server.session=dict(serial="fake",key="test",limits=self.limits)
        data=dict(self.data,hardware=True,key="test",plans=[shot()],retain=True)
        data["plans"][0]["frames"][0]["step"]="endpoint"
        server.api("run",data)
        try:
            self.wait_holding()
            self.assertEqual(launch.call_count,1)
        finally:
            server.api("abort",{})
        self.assertIn("Idle requested",self.wait()["state"])
        self.assertEqual([c.args[0][-1] for c in launch.call_args_list],["--retain","--idle"])

    def test_rwg_carry(self):
        from weiyi import tables
        def table(*args,**kwargs):
            return args[0],kwargs
        _,stages=translate(shot(),self.limits)
        a=stages[1]
        import copy
        b=copy.deepcopy(a)
        b[-1][1]["sbg"][0]=(0,.02,0)
        rows=[kw for name,kw in tables([a,a,b,stages[0],a],table) if name=="rwg0"]
        self.assertEqual(rows[1],dict(rf=[0],org=[],sbg={},dio=[]))
        self.assertEqual(rows[2]["sbg"],{0:(None,.02,None)})
        self.assertEqual(rows[3]["rf"],[])
        self.assertEqual(len(rows[4]["sbg"]),32)

    def test_abort(self):
        server.api("run",self.data)
        server.api("abort",{})
        self.assertEqual(self.wait()["state"],"Aborted")

    def test_block_live(self):
        with self.assertRaises(ValueError):
            server.api("run",dict(self.data,hardware=True))

    def test_tone_bank(self):
        plan = shot()
        row = plan["frames"][0]["out"][0]
        row["values"]["Amplitude"] = [.02,.02,"Hold"]
        row["tones"] = [[0,.02,0],[-1,.01,90]]
        with self.assertRaises(ValueError):
            translate(plan,self.limits)
        self.limits["rwg:1:0"].update(max_tones=2,max_offset_MHz=1)
        lanes, stages = translate(plan,self.limits)
        sbg = stages[1][-1][1]["sbg"]
        self.assertEqual(sbg[1],(-1,.01,.25))
        self.assertEqual(len(sbg),32)
        self.assertTrue(all(sbg[i][1]==0 for i in range(2,32)))
        row["tones"][1][1]=.04
        with self.assertRaises(ValueError):
            translate(plan,self.limits)
        row["tones"][1]=[1,.01,0]
        with self.assertRaises(ValueError):
            translate(plan,self.limits)

    def test_rf(self):
        lanes,stages = translate(shot(),self.limits)
        self.assertEqual(lanes,{(1,0):100})
        self.assertEqual(len(stages),3)
        self.assertEqual(stages[1][-1][3]["sbg"],{})
        self.assertEqual(sum(bool(x[1]) for x in stages[1][-1][1]["sbg"].values()),1)

    @patch("server.subprocess.run")
    def test_preflight_all(self, launch):
        server.live=True
        server.session=dict(serial="fake",key="test",limits=self.limits)
        self.data.update(hardware=True,key="test")
        row=self.data["plans"][1]["frames"][0]["out"][0]
        row["port"]="rwg:1:1"
        with self.assertRaises(ValueError):
            server.api("run",self.data)
        launch.assert_not_called()
        row["port"]="rwg:1:0"
        server.api("run",self.data)
        self.assertEqual(self.wait()["done"],2)
        self.assertEqual(launch.call_count,2)
        self.assertIsNone(server.session)


if __name__ == "__main__":
    unittest.main()

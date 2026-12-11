import unittest
from contextlib import ExitStack
from unittest.mock import patch

import generate


class GenerateTest(unittest.TestCase):
    def test_default_runs_runtime_groups_but_legacy_groups_can_be_selected(self):
        runtime = ("arena", "effects", "key_art", "belt_surfaces", "belt_loadout",
                   "belt_opponents", "belt_landmarks", "colossus")
        legacy = ("surfaces", "characters")
        with ExitStack() as stack:
            jobs = {name: stack.enter_context(patch.object(generate, name))
                    for name in (*runtime, *legacy)}
            generate.generate([])
            for name in runtime:
                jobs[name].assert_called_once_with()
            for name in legacy:
                jobs[name].assert_not_called()
            generate.generate(legacy)
            for name in (*runtime, *legacy):
                jobs[name].assert_called_once_with()

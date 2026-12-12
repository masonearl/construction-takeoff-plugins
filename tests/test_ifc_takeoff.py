import json
import re
from pathlib import Path
import shutil
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / 'ifc-takeoff'
TEXT_SUFFIXES = {'.js', '.mjs', '.json', '.md', '.ifc', ''}
TOOLS = ('load_ifc', 'list_elements', 'get_quantities', 'export_quantities', 'export_takeoff_model', 'close_model')


def package_files():
    return [p for p in PACKAGE.rglob('*') if p.is_file() and 'node_modules' not in p.parts]


class IfcTakeoffPackageTests(unittest.TestCase):
    def test_code_imports_only_the_package_node_and_declared_dependencies(self):
        allowed = set(json.loads((PACKAGE / 'package.json').read_text())['dependencies'])
        for path in package_files():
            if path.suffix not in ('.js', '.mjs'):
                continue
            for specifier in re.findall(r"""from\s+['"]([^'"]+)['"]""", path.read_text()):
                if specifier.startswith('node:'):
                    continue
                if specifier.startswith('.'):
                    target = (path.parent / specifier).resolve()
                    self.assertTrue(target.is_relative_to(PACKAGE), f'{path.name} imports {specifier} from outside the package')
                    continue
                name = '/'.join(specifier.split('/')[:2]) if specifier.startswith('@') else specifier.split('/')[0]
                self.assertIn(name, allowed, f'{path.name} imports undeclared {specifier}')

    def test_package_has_no_local_paths_or_private_source_paths(self):
        for path in package_files():
            if path.suffix not in TEXT_SUFFIXES or path.name == 'package-lock.json':
                continue
            text = path.read_text()
            for needle in ('/Users/', '/home/', 'cloud/lib'):
                self.assertNotIn(needle, text, f'{path.relative_to(ROOT)} contains {needle}')

    def test_package_is_self_contained_and_mit(self):
        manifest = json.loads((PACKAGE / 'package.json').read_text())
        self.assertEqual(manifest['license'], 'MIT')
        self.assertTrue(manifest['private'], 'the package must not publish to npm')
        self.assertEqual((PACKAGE / 'LICENSE').read_text(), (ROOT / 'LICENSE').read_text())

    def test_third_party_notices_cover_dependencies_and_that_open(self):
        manifest = json.loads((PACKAGE / 'package.json').read_text())
        notices = (PACKAGE / 'THIRD-PARTY-NOTICES.md').read_text()
        for name, version in manifest['dependencies'].items():
            self.assertIn(f'{name} {version}', notices)
        self.assertIn('MPL-2.0', notices)
        self.assertIn('unmodified', notices)
        for name in ('@thatopen/components', '@thatopen/fragments', '@thatopen/services'):
            self.assertIn(name, notices)
        self.assertIn('ifc-takeoff/THIRD-PARTY-NOTICES.md', (ROOT / 'README.md').read_text())

    def test_test_models_record_a_license_and_expected_totals(self):
        models = PACKAGE / 'test-models'
        readme = (models / 'README.md').read_text()
        expected = json.loads((models / 'expected-totals.json').read_text())
        files = sorted(p.name for p in models.glob('*.ifc'))
        self.assertEqual(files, sorted(m['file'] for m in expected['models']))
        for name in files:
            self.assertRegex(readme, rf'`{name}` \|[^\n]*MIT, synthetic')
        classes = {e['ifcClass'] for m in expected['models'] for e in m['elements']}
        self.assertLessEqual({'IfcPipeSegment', 'IfcPipeFitting', 'IfcDistributionChamberElement', 'IfcCivilElement', 'IfcWall'}, classes)

    def test_readme_documents_every_tool_and_the_manifest_fields(self):
        readme = (PACKAGE / 'README.md').read_text()
        for tool in TOOLS:
            self.assertIn(f'`{tool}`', readme)
        for field in ('formatVersion', 'assetSHA256', 'elements[].id', 'elements[].node', 'quantities[].unit', 'questions'):
            self.assertIn(field, readme)

    @unittest.skipUnless(shutil.which('npm') and (PACKAGE / 'node_modules').exists(), 'run npm ci in ifc-takeoff first')
    def test_npm_test_passes(self):
        result = subprocess.run(['npm', 'test'], cwd=PACKAGE, capture_output=True, text=True, timeout=300)
        self.assertEqual(result.returncode, 0, result.stdout[-4000:] + result.stderr[-2000:])


if __name__ == '__main__':
    unittest.main()

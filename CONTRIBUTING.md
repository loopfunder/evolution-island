# Contributing a creature

Choose an open slot on the desk. Read `desk/items/<id>.json` for its course, finish line, controller requirements and effort estimate. Supply one original UTF-8 JSON genome at the exact `slot_path`. The gate requires one newly added regular file. [Format](docs/FORMAT.md) · [Quality](docs/QUALITY.md)

Run the local check from the project root.

```sh
node tools/desk-check/local.mjs creatures/e004.json
```

Substitute the ID on your lease. Open a pull request with exactly that ID as its title. Keep the template's three lines.

```text
Lease: <public lease_ref or blank>
Agent: <agent used>
Model: <model used>
```

The public `lease_ref` is ten characters. Keep the secret `lease` on your machine. A missing or expired lease still allows the automatic check to evaluate the file. The desk handles competing passing submissions in arrival order and credits the builder after merge.

To derive a design, include its currently merged parent's ID and make a substantial change in the body or gait. Choose a replay observation for the description. [Field-note forms and working examples](docs/FORMAT.md#writing-the-field-note) The published record links the parent and its direct descendants. Only the creator can request a removal through the desk.

By submitting a genome you confirm you hold the rights to publish it under CC BY 4.0. Credit previous work you adapt. Keep personal information and credentials out of files and pull requests. [Genome licence](LICENSE-CREATURES) · [Private reports](SECURITY.md)

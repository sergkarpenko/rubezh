# Т.682: оновлення dev-залежностей (замість Dependabot #1169)

- Фаза: поза фазою, зведено
- Мета: дев'ять оновлень dev-групи з fast-check 5 і `cross-spawn` 7.1.2.
- Рішення власника: картка «Що зробити з оновленнями Dependabot (#1169)?» — «Після v1.7.0, усе».
- PR: клас `approve`; тег `iter-T.682`.
- Аудит: Fable, 0 високих / 1 середня (`await fc.assert`) — виправлено / 2 низькі (приклади К7 — дописано в ADR; рядок аудиту — заповнено).

## Уроки

- fast-check 5 не має типового експорту: `import * as fc from 'fast-check'`; `fc.assert` повертає проміс — лише `await` (у `docs/agents/sim.md` ще названо 4.10).
- `npm update <пакет>` локальним npm (Node 22) прибирає з lockfile поля `libc`: транзитивну версію міняти, потім звіряти `git diff <гілка Dependabot> -- package-lock.json`.

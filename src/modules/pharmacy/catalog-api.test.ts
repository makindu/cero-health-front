import { describe, expect, it } from 'vitest';
import { catalogItemFromApi, importRowToWire, productToImport } from './catalog-api';
import { holdsStock } from './packaging';

describe('catalogue de la pharmacie (API)', () => {
  it('produit principal conditionné : porte son propre stock', () => {
    const i = catalogItemFromApi({ id: 7, nature: 'medication', is_active: true, stock_per_unit: 100, unit_label: 'Boîte', base_unit_label: 'Comprimé', price_minor: 5000, article: { name: 'Amoxicilline', code_manuel: 'AMX' } }, 'USD');
    expect(i).toMatchObject({ id: '7', code: 'AMX', label: 'Amoxicilline', price: { minor: 5000, currency: 'USD' }, active: true, unit: 'Boîte', baseUnit: 'Comprimé', stock: { itemId: '7', perUnit: 100 } });
    expect(holdsStock(i)).toBe(true);
  });

  it('unité dérivée : puise dans le stock du produit principal', () => {
    const i = catalogItemFromApi({ id: 8, stock_item_id: 7, stock_per_unit: 10, unit_label: 'Plaquette', price_minor: 600, is_active: true, article: { name: 'Amoxicilline — Plaquette' } }, 'USD');
    expect(i.stock).toEqual({ itemId: '7', perUnit: 10 });
    expect(holdsStock(i)).toBe(false);
  });

  it('produit simple, sans prix ni code : valeurs sûres', () => {
    const i = catalogItemFromApi({ id: 3, generic_name: 'Paracétamol', is_active: false, stock_per_unit: 1, article: null }, '');
    expect(i).toMatchObject({ code: '3', label: 'Paracétamol', price: { minor: 0, currency: '' }, active: false });
    expect(i.stock).toBeUndefined();
  });

  it('corps d\'importation : unités mineures, extras seulement si conditionné', () => {
    const wire = importRowToWire({ code: 'AMX', label: 'Amoxicilline', price: 50, active: true, perPack: 100, unit: 'Boîte', baseUnit: 'Comprimé', extras: [{ label: 'Plaquette', perUnit: 10, price: 6.5 }] });
    expect(wire).toEqual({ code: 'AMX', label: 'Amoxicilline', price_fine: 500000, is_active: true, per_pack: 100, unit_label: 'Boîte', base_unit_label: 'Comprimé', extras: [{ label: 'Plaquette', per_unit: 10, price_fine: 65000 }] });
    const simple = importRowToWire({ label: 'Zinc', price: 4.05, active: true, perPack: 1, unit: '', baseUnit: '', extras: [{ label: 'x', perUnit: 1, price: 1 }] });
    expect(simple).toEqual({ label: 'Zinc', price_fine: 40500, is_active: true, per_pack: 1, unit_label: null, base_unit_label: null, extras: [] });
  });

  it('un prix à plus de 2 décimales est gardé exact, jamais arrondi', () => {
    const i = catalogItemFromApi({ id: 9, nature: 'medication', is_active: true, price_minor: 4, price_fine: 357, article: { name: 'Novalgine comprimé', code_manuel: 'NOV' } }, 'USD');
    expect(i.price.minor).toBe(4);
    expect(i.priceFine).toBe(357);
    const wire = importRowToWire({ code: 'NOV', label: 'Novalgine comprimé', price: 0.0357, active: true, perPack: 1, unit: '', baseUnit: '', extras: [] });
    expect(wire.price_fine).toBe(357);
    // Modifier la désignation d'un tel produit ne doit pas arrondir son prix.
    expect(productToImport(i, { perPack: 1, unit: '', baseUnit: '', extras: [] }).price).toBe(0.0357);
    expect(importRowToWire({ label: 'Abaisse langue', price: 0.014, active: true, perPack: 1, unit: '', baseUnit: '', extras: [] }).price_fine).toBe(140);
  });

  it('la famille est envoyée seulement si le fichier l\'a précisée', () => {
    expect(importRowToWire({ label: 'Gants', price: 1, active: true, perPack: 1, unit: 'Pièce', baseUnit: '', extras: [], nature: 'consumable' }).nature).toBe('consumable');
    expect('nature' in importRowToWire({ label: 'Gants', price: 1, active: true, perPack: 1, unit: '', baseUnit: '', extras: [] })).toBe(false);
  });

  it('le stock initial part avec la ligne : quantité, coût en texte exact, péremption', () => {
    const w = importRowToWire({ label: 'Zinc', price: 4.05, active: true, perPack: 1, unit: 'Flacon', baseUnit: '', extras: [], stock: { quantity: 20, unitCost: 2.5, expiresAt: '2099-12-31' } });
    expect([w.quantity, w.unit_cost, w.expiration_date]).toEqual([20, '2.5', '2099-12-31']);
    const none = importRowToWire({ label: 'Zinc', price: 4.05, active: true, perPack: 1, unit: '', baseUnit: '', extras: [] });
    expect(['quantity', 'unit_cost', 'expiration_date'].some((k) => k in none)).toBe(false);
  });

  it('la famille du produit est lue ; une valeur inconnue est ignorée', () => {
    expect(catalogItemFromApi({ id: 1, nature: 'consumable', is_active: true, article: { name: 'Gants' } }, 'USD').nature).toBe('consumable');
    expect(catalogItemFromApi({ id: 2, nature: 'medical_device', is_active: true, article: { name: 'Tensiomètre' } }, 'USD').nature).toBe('medical_device');
    expect(catalogItemFromApi({ id: 3, nature: 'procedure', is_active: true, article: { name: 'Acte' } }, 'USD').nature).toBeUndefined();
    expect(catalogItemFromApi({ id: 4, is_active: true, unit_label: 'Comprimé', article: { name: 'Zinc' } }, 'USD').unit).toBe('Comprimé');
  });

  it('sans prix exact fourni, le prix en cents sert de repli', () => {
    const i = catalogItemFromApi({ id: 1, is_active: true, price_minor: 5000, article: { name: 'X' } }, 'USD');
    expect(i.priceFine).toBeUndefined();
    expect(productToImport(i, { perPack: 1, unit: '', baseUnit: '', extras: [] }).price).toBe(50);
  });

  it('le formulaire d\'un produit passe par la même ligne d\'importation', () => {
    const p = productToImport({ code: 'AMX', label: 'Amoxicilline', price: { minor: 5000, currency: 'USD' }, active: true }, { perPack: 100, unit: 'Boîte', baseUnit: 'Comprimé', extras: [{ label: 'Plaquette', perUnit: 10, price: 6.5 }] });
    expect(p).toMatchObject({ code: 'AMX', price: 50, perPack: 100, extras: [{ label: 'Plaquette', perUnit: 10, price: 6.5 }] });
  });
});

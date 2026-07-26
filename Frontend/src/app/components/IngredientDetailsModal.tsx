import { useState, useEffect } from 'react';
import { X, Leaf, Calendar, MapPin, TrendingUp } from 'lucide-react';
import { Card, StatusBadge } from './ui-shared';
import type { Ingredient } from '../data/ingredients';
import { fetchIngredientProductUsages, type IngredientProductUsage } from '../services/ingredientService';

interface IngredientDetailsModalProps {
  ingredient: Ingredient | null;
  open: boolean;
  onClose: () => void;
}

export function IngredientDetailsModal({ ingredient, open, onClose }: IngredientDetailsModalProps) {
  const [productUsage, setProductUsage] = useState<IngredientProductUsage[]>([]);

  useEffect(() => {
    if (!open || !ingredient) {
      setProductUsage([]);
      return;
    }
    fetchIngredientProductUsages(ingredient.id)
      .then(setProductUsage)
      .catch(() => setProductUsage([]));
  }, [open, ingredient?.id]);

  if (!open || !ingredient) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div className="max-w-3xl w-full mx-4 max-h-[90vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
        <Card className="p-6">
          {/* Header */}
          <div className="flex items-start justify-between mb-6 pb-4 border-b border-border">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-lg bg-muted border border-border flex items-center justify-center">
                <Leaf className="w-6 h-6 text-primary" />
              </div>
              <div>
                <h2 className="text-foreground" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
                  {ingredient.name}
                </h2>
                <p className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                  {ingredient.code} • {ingredient.category}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Ingredient Information */}
          <div className="mb-6">
            <h3 className="text-foreground mb-4" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>
              Raw Material Details
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 bg-background rounded-lg border border-border">
                <div className="flex items-center gap-2 mb-1">
                  <TrendingUp className="w-4 h-4 text-muted-foreground" />
                  <span className="text-muted-foreground" style={{ fontSize: '0.6875rem', fontWeight: 500 }}>CURRENT PRICE</span>
                </div>
                <div className="text-foreground" style={{ fontSize: '1.125rem', fontWeight: 600 }}>
                  ${ingredient.currentPrice.toFixed(2)}<span className="text-muted-foreground" style={{ fontSize: '0.875rem', fontWeight: 400 }}>/{ingredient.unit}</span>
                </div>
                <div className={`text-xs mt-1 ${ingredient.priceChange >= 0 ? 'text-danger' : 'text-success'}`}>
                  {ingredient.priceChange >= 0 ? '+' : ''}{ingredient.priceChange.toFixed(2)}% from previous
                </div>
              </div>

              <div className="p-4 bg-background rounded-lg border border-border">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-muted-foreground" style={{ fontSize: '0.6875rem', fontWeight: 500 }}>STATUS</span>
                </div>
                <div className="mt-2">
                  <StatusBadge status={ingredient.status} />
                </div>
              </div>

              <div className="p-4 bg-background rounded-lg border border-border">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-muted-foreground" style={{ fontSize: '0.6875rem', fontWeight: 500 }}>VENDOR</span>
                </div>
                <div className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                  {ingredient.vendor}
                </div>
              </div>

              <div className="p-4 bg-background rounded-lg border border-border">
                <div className="flex items-center gap-2 mb-1">
                  <MapPin className="w-4 h-4 text-muted-foreground" />
                  <span className="text-muted-foreground" style={{ fontSize: '0.6875rem', fontWeight: 500 }}>ORIGIN</span>
                </div>
                <div className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                  {ingredient.origin}
                </div>
              </div>

              <div className="p-4 bg-background rounded-lg border border-border col-span-2">
                <div className="flex items-center gap-2 mb-1">
                  <Calendar className="w-4 h-4 text-muted-foreground" />
                  <span className="text-muted-foreground" style={{ fontSize: '0.6875rem', fontWeight: 500 }}>LAST UPDATED</span>
                </div>
                <div className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                  {new Date(ingredient.lastUpdated).toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Product Usage Section */}
          <div>
            <h3 className="text-foreground mb-4" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>
              Product Usage
            </h3>
            {productUsage.length === 0 ? (
              <div className="p-8 bg-background rounded-lg border border-border text-center">
                <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                  This ingredient is not currently used in any products.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto bg-card rounded-lg border border-border">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border bg-muted/30">
                      <th className="text-left py-3 px-4 text-muted-foreground" style={{ fontSize: '0.75rem', fontWeight: 500 }}>
                        PRODUCT NAME
                      </th>
                      <th className="text-left py-3 px-4 text-muted-foreground" style={{ fontSize: '0.75rem', fontWeight: 500 }}>
                        QUANTITY USED
                      </th>
                      <th className="text-left py-3 px-4 text-muted-foreground" style={{ fontSize: '0.75rem', fontWeight: 500 }}>
                        UNIT
                      </th>
                      <th className="text-left py-3 px-4 text-muted-foreground" style={{ fontSize: '0.75rem', fontWeight: 500 }}>
                        % OF FORMULA
                      </th>
                      <th className="text-left py-3 px-4 text-muted-foreground" style={{ fontSize: '0.75rem', fontWeight: 500 }}>
                        COST
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {productUsage.map((item, idx) => (
                      <tr
                        key={`${item.product_id}-${idx}`}
                        className="border-b border-muted last:border-0 hover:bg-muted/60 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                            {item.product_name}
                          </div>
                          <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
                            {item.product_id}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-foreground" style={{ fontSize: '0.8125rem' }}>
                          {item.quantity}
                        </td>
                        <td className="py-3 px-4 text-foreground" style={{ fontSize: '0.8125rem' }}>
                          {item.unit}
                        </td>
                        <td className="py-3 px-4 text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                          {item.percentage != null ? `${item.percentage.toFixed(1)}%` : '—'}
                        </td>
                        <td className="py-3 px-4 text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                          ${(item.cost ?? 0).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

import { useState, useEffect, type CSSProperties } from 'react';
import { Link2, X, Eye, EyeOff } from 'lucide-react';
import { Button } from './ui/button';

export type ConfigurePanelConnector = {
  id: string;
  name: string;
  provider: string;
  connectorType: 'sap-ariba' | 'coupa' | string;
  lastSync?: string;
};

type Props = {
  connector: ConfigurePanelConnector | null;
  isOpen: boolean;
  onClose: () => void;
};

const labelStyle: CSSProperties = {
  fontSize: '12px',
  color: '#7A9898',
  marginBottom: '4px',
  display: 'block',
};

const inputStyle: CSSProperties = {
  width: '100%',
  padding: '8px 12px',
  border: '1px solid #C8DFDF',
  borderRadius: '8px',
  fontSize: '13px',
  background: 'white',
  boxSizing: 'border-box',
};

const helperStyle: CSSProperties = {
  fontSize: '11px',
  color: '#7A9898',
  marginTop: '3px',
};

export function ConfigurePanel({ connector, isOpen, onClose }: Props) {
  const [slideIn, setSlideIn] = useState(false);
  const [showSecret, setShowSecret] = useState(false);

  useEffect(() => {
    if (connector && isOpen) {
      setSlideIn(false);
      const id = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setSlideIn(true));
      });
      return () => window.cancelAnimationFrame(id);
    }
    setSlideIn(false);
  }, [connector?.id, isOpen]);

  if (!connector || !isOpen) return null;

  const { connectorType } = connector;
  const isAriba = connectorType === 'sap-ariba';
  const isCoupa = connectorType === 'coupa';

  return (
    <>
      <div
        role="presentation"
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0,0,0,0.3)',
          zIndex: 50,
        }}
        onClick={onClose}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      />
      <div
        className="transition-transform duration-300 ease-out"
        style={{
          position: 'fixed',
          right: 0,
          top: 0,
          bottom: 0,
          width: 480,
          maxWidth: '100vw',
          backgroundColor: 'white',
          zIndex: 51,
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '-4px 0 24px rgba(0,0,0,0.08)',
          transform: slideIn ? 'translateX(0)' : 'translateX(100%)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderBottom: '1px solid #C8DFDF',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <Link2 style={{ width: 20, height: 20, color: '#2D7D7D', flexShrink: 0, marginTop: 2 }} />
            <div>
              <div style={{ fontSize: '16px', fontWeight: 600, color: '#556161' }}>{connector.name}</div>
              <div style={{ fontSize: '13px', color: '#7A9898', marginTop: 2 }}>{connector.provider}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: 4,
              color: '#556161',
              display: 'flex',
            }}
          >
            <X style={{ width: 18, height: 18 }} />
          </button>
        </div>

        {/* Scrollable body — Auth only */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
          <div>
              <label style={labelStyle}>Client ID</label>
              <input type="text" style={inputStyle} defaultValue="" placeholder="Client ID" />

              <div style={{ marginTop: 16 }}>
                <label style={labelStyle}>Client Secret</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showSecret ? 'text' : 'password'}
                    style={{ ...inputStyle, paddingRight: 40 }}
                    defaultValue=""
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((s) => !s)}
                    style={{
                      position: 'absolute',
                      right: 8,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: 4,
                      color: '#7A9898',
                    }}
                    aria-label={showSecret ? 'Hide secret' : 'Show secret'}
                  >
                    {showSecret ? <EyeOff style={{ width: 16, height: 16 }} /> : <Eye style={{ width: 16, height: 16 }} />}
                  </button>
                </div>
              </div>

              <div style={{ marginTop: 16 }}>
                <label style={labelStyle}>Token URL</label>
                <input type="text" style={inputStyle} defaultValue="" placeholder="https://..." />
              </div>

              {isAriba && (
                <>
                  <div style={{ marginTop: 16 }}>
                    <label style={labelStyle}>Realm Name</label>
                    <input type="text" style={inputStyle} defaultValue="" placeholder="Realm" />
                    <div style={helperStyle}>Your SAP Ariba account realm identifier</div>
                  </div>
                  <div style={{ marginTop: 16 }}>
                    <label style={labelStyle}>Environment</label>
                    <select style={{ ...inputStyle, cursor: 'pointer' }}>
                      <option>Production</option>
                      <option>Sandbox</option>
                    </select>
                  </div>
                </>
              )}

              {isCoupa && (
                <>
                  <div style={{ marginTop: 16 }}>
                    <label style={labelStyle}>Instance URL</label>
                    <input
                      type="text"
                      style={inputStyle}
                      placeholder="https://yourcompany.coupahost.com"
                    />
                    <div style={helperStyle}>Your Coupa-hosted instance URL</div>
                  </div>
                  <div style={{ marginTop: 16 }}>
                    <label style={labelStyle}>OAuth Scope</label>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
                      {(['Contracts', 'Purchase Orders', 'Invoices', 'Suppliers'] as const).map((scope) => (
                        <label
                          key={scope}
                          style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '13px', color: '#556161', cursor: 'pointer' }}
                        >
                          <input
                            type="checkbox"
                            defaultChecked={scope === 'Contracts'}
                            style={{ accentColor: '#2D7D7D', width: 16, height: 16 }}
                          />
                          {scope}
                        </label>
                      ))}
                    </div>
                  </div>
                </>
              )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            borderTop: '1px solid #C8DFDF',
            padding: '16px 20px',
            flexShrink: 0,
            background: 'white',
          }}
        >
          <div style={{ display: 'flex', gap: 12 }}>
            <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
              Cancel
            </Button>
            <button
              type="button"
              className="flex-1 rounded-md text-sm font-medium text-white shadow-sm"
              style={{ background: '#2D7D7D', padding: '8px 16px', border: 'none', cursor: 'pointer' }}
              onClick={onClose}
            >
              Save Configuration
            </button>
          </div>
          <p style={{ fontSize: '11px', color: '#7A9898', marginTop: 10, textAlign: 'center' }}>
            Changes take effect on next sync
          </p>
        </div>
      </div>
    </>
  );
}

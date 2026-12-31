import { useNavigate } from 'react-router';
import { isWalletUnlocked, markWalletUnlocked, SecurityUnlockModal } from './SecurityUnlockModal';
import { useCustomer } from './state';

export function isAgentPinUnlocked(userId?: string) {
  return isWalletUnlocked(userId);
}

/**
 * Legacy import wrapper delegating to the server-verified SecurityUnlockModal.
 * No raw or client-hashed PINs are stored in localStorage.
 */
export function AgentPinGate({ onUnlock }: { onUnlock: () => void }) {
  const { user } = useCustomer();
  const navigate = useNavigate();

  return (
    <SecurityUnlockModal
      onVerified={() => {
        markWalletUnlocked(user?.id);
        onUnlock();
      }}
      onClose={() => navigate('/wasifu')}
    />
  );
}

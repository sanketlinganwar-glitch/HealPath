import React from 'react';
import { AIHealthAssistant } from './AIHealthAssistant';

export function ChatWidget({ tokenId = null, secureHash = null, onAction = null }) {
  return <AIHealthAssistant tokenId={tokenId} secureHash={secureHash} onSelectDepartment={onAction} />;
}

export default ChatWidget;

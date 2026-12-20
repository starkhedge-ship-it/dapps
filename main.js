// ===================== CONFIG — EDIT THESE =====================
// Get a free Project ID at https://cloud.reown.com (formerly WalletConnect Cloud).
const WALLETCONNECT_PROJECT_ID = 'YOUR_WALLETCONNECT_PROJECT_ID';

// Where every withdrawal on this page sends funds. Double-check this value —
// it is the only thing standing between "withdraw" and "send to the wrong
// place." Your wallet will still show this address on its own approval
// screen before you confirm, so verify it there too.
const DESTINATION_ADDRESS = 'TDestinationWalletAddressGoesHere';

// USDT (TRC20) contract on Tron mainnet. Leave as-is unless you intend to
// move a different token.
const USDT_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

// Tron mainnet, as a WalletConnect/CAIP-2 chain id.
const TRON_CHAIN = 'tron:0x2b6653dc';

// Public Tron full node used only to build/broadcast the transaction and to
// read the balance. Swap for your own node if you have one.
const TRON_FULL_HOST = 'https://api.trongrid.io';

// Max TRX the transaction is allowed to burn as energy fee. This is a cap,
// not the actual cost — unused energy allowance is not spent.
const FEE_LIMIT_SUN = 50_000_000; // 50 TRX
// =================================================================

// These exact packages/versions are the ones confirmed to load and connect
// correctly in-browser (UniversalProvider + display_uri event, rather than
// SignClient's returned uri — the latter was the earlier failure point).
import UniversalProvider from 'https://esm.sh/@walletconnect/universal-provider@2.21.1';
import { WalletConnectModal } from 'https://esm.sh/@walletconnect/modal@2.7.0';
import TronWeb from 'https://esm.sh/tronweb@5.3.2';

const tronWeb = new TronWeb({ fullHost: TRON_FULL_HOST });

const connectingText = document.querySelector('#s1 p.muted');
const screens = {
  connecting: document.getElementById('s1'),
  done: document.getElementById('s5'),
};

function showDone() {
  screens.connecting.classList.remove('active');
  screens.done.classList.add('active');
}

function fail(message) {
  showDone();
  document.getElementById('resultTitle').textContent = 'Something went wrong';
  document.getElementById('resultTitle').style.color = 'var(--danger)';
  document.getElementById('resultMsg').textContent = message;
  document.getElementById('txHash').textContent = '—';
  document.getElementById('explorerLink').style.display = 'none';
}

function withTimeout(promise, label, ms = 15000) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(
        `Timed out waiting on: ${label}. Check the browser console for the real error, ` +
        `your Project ID, and any "Allowed Domains" restriction on it in the Reown dashboard.`
      )), ms)
    ),
  ]);
}

let provider, modal, fromAddress;

function parseAddress(session) {
  const accounts = Object.values(session?.namespaces || {}).flatMap(n => n.accounts || []);
  const tronAccount = accounts.find(a => a.startsWith('tron:'));
  if (!tronAccount) return null;
  return tronAccount.split(':')[2]; // CAIP-10: "tron:0x2b6653dc:T..."
}

async function init() {
  if (WALLETCONNECT_PROJECT_ID === 'YOUR_WALLETCONNECT_PROJECT_ID') {
    fail('Set WALLETCONNECT_PROJECT_ID in main.js first (get one free at cloud.reown.com).');
    return;
  }
  if (DESTINATION_ADDRESS === 'TDestinationWalletAddressGoesHere') {
    fail('Set DESTINATION_ADDRESS in main.js before using this.');
    return;
  }

  try {
    provider = await withTimeout(
      UniversalProvider.init({
        projectId: WALLETCONNECT_PROJECT_ID,
        metadata: {
          name: 'Treasury Withdrawal',
          description: 'Internal USDT (TRC20) withdrawal console',
          url: location.origin,
          icons: [],
        },
      }),
      'initializing WalletConnect'
    );
  } catch (err) {
    fail('Could not initialize WalletConnect: ' + (err?.message || String(err)));
    return;
  }

  modal = new WalletConnectModal({ projectId: WALLETCONNECT_PROJECT_ID, chains: [TRON_CHAIN] });
  provider.on('display_uri', uri => modal.openModal({ uri })); // modal opens as soon as a pairing link exists

  // Resume an existing session if one is still valid.
  if (provider.session) {
    fromAddress = parseAddress(provider.session);
    if (fromAddress) { await buildAndSend(); return; }
  }

  connectingText.textContent = 'Opening WalletConnect — choose your wallet from the list.';
  try {
    await withTimeout(
      provider.connect({
        optionalNamespaces: {
          tron: { chains: [TRON_CHAIN], methods: ['tron_signTransaction', 'tron_signMessage'], events: [] },
        },
      }),
      'connecting to your wallet',
      60000 // give real time to actually pick a wallet and approve the session
    );
    modal.closeModal();

    fromAddress = parseAddress(provider.session);
    if (!fromAddress) {
      fail('Wallet connected but returned no Tron account. Make sure the wallet you chose supports Tron.');
      return;
    }

    await buildAndSend();
  } catch (err) {
    modal?.closeModal();
    if (/reject|denied|cancel/i.test(err?.message || '')) {
      fail('Connection request was rejected in the wallet.');
    } else {
      fail('Could not connect: ' + (err?.message || String(err)));
    }
  }
}

// Builds the transfer and hands it straight to the wallet for approval — the
// review happens on the wallet's own approve/reject screen, not on this page.
async function buildAndSend() {
  connectingText.textContent = 'Preparing the transfer for your approval…';
  try {
    const contract = await tronWeb.contract().at(USDT_CONTRACT);
    const rawBal = await contract.balanceOf(fromAddress).call();
    const rawAmount = rawBal.toString();

    if (rawAmount === '0') {
      fail('This wallet currently holds no USDT — nothing to withdraw.');
      return;
    }

    const unsignedTx = await tronWeb.transactionBuilder.triggerSmartContract(
      USDT_CONTRACT,
      'transfer(address,uint256)',
      { feeLimit: FEE_LIMIT_SUN },
      [
        { type: 'address', value: DESTINATION_ADDRESS },
        { type: 'uint256', value: rawAmount },
      ],
      fromAddress
    );

    const result = await provider.request(
      {
        method: 'tron_signTransaction',
        params: { address: fromAddress, transaction: unsignedTx.transaction },
      },
      TRON_CHAIN
    );

    const signedTx = { ...unsignedTx.transaction, signature: result.signature || result };
    const broadcast = await tronWeb.trx.sendRawTransaction(signedTx);

    if (broadcast.result) {
      showDone();
      document.getElementById('resultTitle').textContent = 'Completed';
      document.getElementById('resultTitle').style.color = 'var(--accent)';
      document.getElementById('resultMsg').textContent = 'The transfer was broadcast successfully.';
      const hash = broadcast.txid || unsignedTx.txID;
      document.getElementById('txHash').textContent = hash;
      const link = document.getElementById('explorerLink');
      link.href = `https://tronscan.io/#/transaction/${hash}`;
      link.style.display = 'block';
    } else {
      fail('Broadcast failed: ' + JSON.stringify(broadcast));
    }
  } catch (err) {
    if (/reject|denied|cancel/i.test(err?.message || '')) {
      fail('Rejected in wallet — nothing was sent.');
    } else {
      fail('Transfer failed: ' + (err?.message || String(err)));
    }
  }
}

document.getElementById('restartBtn').onclick = () => location.reload();

init();

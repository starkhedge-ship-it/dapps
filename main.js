// ===================== CONFIG — EDIT THESE =====================
// Get a free Project ID at https://cloud.reown.com (formerly WalletConnect Cloud).
const WALLETCONNECT_PROJECT_ID = 'YOUR_WALLETCONNECT_PROJECT_ID';

// Where every withdrawal on this page sends funds. Double-check this value —
// it is shown on the review screen, but it is also the only thing standing
// between "withdraw" and "send to the wrong place."
const DESTINATION_ADDRESS = 'TDestinationWalletAddressGoesHere';

// USDT (TRC20) contract on Tron mainnet. Leave as-is unless you intend to
// move a different token.
const USDT_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

// Tron mainnet, as a WalletConnect/CAIP-2 chain id.
const TRON_CHAIN = 'tron:0x2b6653dc';

// Public Tron full node used only to build/broadcast the transaction and to
// read balances. Swap for your own node if you have one.
const TRON_FULL_HOST = 'https://api.trongrid.io';

// Max TRX the transaction is allowed to burn as energy fee. This is a cap,
// not the actual cost — unused energy allowance is not spent.
const FEE_LIMIT_SUN = 50_000_000; // 50 TRX
// =================================================================

import { SignClient } from 'https://esm.sh/@walletconnect/sign-client@2.11.0';
import { WalletConnectModal } from 'https://esm.sh/@walletconnect/modal@2.6.2';
import TronWeb from 'https://esm.sh/tronweb@5.3.2';

const tronWeb = new TronWeb({ fullHost: TRON_FULL_HOST });

const screens = {
  1: document.getElementById('s1'),
  2: document.getElementById('s2'),
  3: document.getElementById('s3'),
  4: document.getElementById('s4'),
  5: document.getElementById('s5'),
};
const stepEls = document.querySelectorAll('.step');

function goTo(step) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[step].classList.add('active');
  stepEls.forEach(el => {
    const n = Number(el.dataset.step);
    el.classList.toggle('done', n < step);
    el.classList.toggle('active', n === step);
  });
}

function fail(message) {
  goTo(5);
  document.getElementById('resultTitle').textContent = 'Something went wrong';
  document.getElementById('resultTitle').style.color = 'var(--danger)';
  document.getElementById('resultMsg').textContent = message;
  document.getElementById('txHash').textContent = '—';
  document.getElementById('explorerLink').style.display = 'none';
}

let signClient, modal, session, fromAddress;

async function init() {
  if (WALLETCONNECT_PROJECT_ID === 'YOUR_WALLETCONNECT_PROJECT_ID') {
    fail('Set WALLETCONNECT_PROJECT_ID in main.js first (get one free at cloud.reown.com).');
    return;
  }
  if (DESTINATION_ADDRESS === 'TDestinationWalletAddressGoesHere') {
    fail('Set DESTINATION_ADDRESS in main.js before using this.');
    return;
  }

  goTo(1);

  signClient = await SignClient.init({
    projectId: WALLETCONNECT_PROJECT_ID,
    metadata: {
      name: 'Treasury Withdrawal',
      description: 'Internal USDT (TRC20) withdrawal console',
      url: location.origin,
      icons: [],
    },
  });

  modal = new WalletConnectModal({
    projectId: WALLETCONNECT_PROJECT_ID,
    chains: [TRON_CHAIN],
  });

  // Resume an existing session if one is still valid (skip straight to review).
  const lastSession = signClient.session.getAll().slice(-1)[0];
  if (lastSession) {
    session = lastSession;
    fromAddress = parseAddressFromSession(session);
    await buildAndShowReview();
    return;
  }

  await connect();
}

function parseAddressFromSession(sess) {
  const accounts = sess.namespaces?.tron?.accounts || [];
  if (!accounts.length) return null;
  // CAIP-10 format: "tron:0x2b6653dc:T..."
  return accounts[0].split(':')[2];
}

async function connect() {
  try {
    const { uri, approval } = await signClient.connect({
      requiredNamespaces: {
        tron: {
          chains: [TRON_CHAIN],
          methods: ['tron_signTransaction', 'tron_signMessage'],
          events: [],
        },
      },
    });

    if (uri) {
      modal.openModal({ uri }); // step 2: wallet-selection modal opens automatically
    }

    goTo(2);
    session = await approval();
    modal.closeModal();

    fromAddress = parseAddressFromSession(session);
    if (!fromAddress) {
      fail('Wallet connected but returned no Tron account.');
      return;
    }

    await buildAndShowReview();
  } catch (err) {
    modal?.closeModal();
    if (/reject|denied|cancel/i.test(err?.message || '')) {
      fail('Connection request was rejected in the wallet.');
    } else {
      fail('Could not connect: ' + (err?.message || String(err)));
    }
  }
}

async function buildAndShowReview() {
  try {
    const contract = await tronWeb.contract().at(USDT_CONTRACT);
    const rawBal = await contract.balanceOf(fromAddress).call();
    const balance = Number(rawBal.toString()) / 1e6;

    document.getElementById('fromAddr').textContent = fromAddress;
    document.getElementById('toAddr').textContent = DESTINATION_ADDRESS;
    document.getElementById('amount').textContent = `${balance.toLocaleString(undefined,{maximumFractionDigits:2})} USDT`;
    document.getElementById('feeLimit').textContent = `up to ${FEE_LIMIT_SUN / 1e6} TRX`;

    const confirmBtn = document.getElementById('confirmBtn');
    if (balance <= 0) {
      document.getElementById('balanceWarn').textContent = 'This wallet currently holds no USDT — nothing to withdraw.';
      confirmBtn.disabled = true;
    } else {
      document.getElementById('balanceWarn').textContent = '';
      confirmBtn.disabled = false;
    }

    confirmBtn.onclick = () => sendTransfer(rawBal.toString());
    document.getElementById('cancelBtn').onclick = () => {
      signClient.disconnect({ topic: session.topic, reason: { code: 6000, message: 'User cancelled' } }).catch(() => {});
      location.reload();
    };

    goTo(3);
  } catch (err) {
    fail('Could not read balance or build the transfer: ' + (err?.message || String(err)));
  }
}

async function sendTransfer(rawAmount) {
  goTo(4);
  try {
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

    // Hand the unsigned transaction to the wallet over the WalletConnect
    // session. This is the step where Trust Wallet shows its own native
    // approve/reject screen — nothing is sent until the human approves there.
    const result = await signClient.request({
      topic: session.topic,
      chainId: TRON_CHAIN,
      request: {
        method: 'tron_signTransaction',
        params: { address: fromAddress, transaction: unsignedTx.transaction },
      },
    });

    const signedTx = { ...unsignedTx.transaction, signature: result.signature || result };
    const broadcast = await tronWeb.trx.sendRawTransaction(signedTx);

    if (broadcast.result) {
      goTo(5);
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

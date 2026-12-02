// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// QoreChain post-quantum precompiles (active on the qorechain-diana testnet).
interface IQorePQC {
    /// ML-DSA-87 (FIPS 204) verification: 2592-byte key, 4627-byte signature.
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external view returns (bool valid);

    /// The ML-DSA-87 key an account registered on chain.
    function pqcKeyStatus(address account)
        external view returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}

/// @title QoreShieldVault
/// @notice The treasury's second lock. Money leaves this vault only with an
/// ML-DSA-87 signature from the guardian — the signature is checked ON CHAIN
/// by the pqcVerify precompile, against the key the chain itself holds for
/// the guardian. A stolen secp256k1 key alone, a stolen agent key, or a
/// prompt-injected agent cannot move anything from here.
///
/// The guardian's key is never stored in this contract: it is read from the
/// chain's key registry on every withdrawal, so a key the guardian rotates
/// on chain is picked up automatically. Anyone may submit a withdrawal (a
/// relayer, the agent, the guardian): what authorises it is the signature,
/// not who sends it. A signature works once (nonce) and only for one vault,
/// one recipient, one amount, one chain.
///
/// On top of the signature the vault enforces its own limits — a per
/// withdrawal cap and a daily cap — so even a valid guardian signature
/// cannot drain the vault in one go. The guardian can also lock the vault
/// in an emergency; unlocking is a guardian-only call too.
///
/// Design note: the precompile interface and the "read the key from the
/// chain, verify the signature on chain" pattern follow QoreChain's
/// Workshop 2 vault (see README credits). The limits, the lock, the
/// domain-separated message and the events are QoreShield's own.
contract QoreShieldVault {
    IQorePQC internal constant PQC_VERIFY = IQorePQC(0x0000000000000000000000000000000000000a01);
    IQorePQC internal constant PQC_KEYS = IQorePQC(0x0000000000000000000000000000000000000a02);

    /// The QoreChain account (EVM address) whose registered ML-DSA-87 key
    /// authorises withdrawals.
    address public immutable guardian;
    /// Per-withdrawal cap, in wei (QOR has 18 decimals on the EVM lane).
    uint256 public immutable perWithdrawalCap;
    /// Daily cap, in wei. Resets every 24h from deployment (UTC days).
    uint256 public immutable dailyCap;
    /// Increases with every withdrawal, so a signature works once.
    uint256 public nonce;
    /// Emergency lock, guardian-only.
    bool public locked;

    /// Amount withdrawn per UTC day, for the daily cap.
    mapping(uint256 => uint256) public withdrawnPerDay;

    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount, uint256 nonce);
    event Locked(address indexed by);
    event Unlocked(address indexed by);

    error GuardianKeyNotRegistered();
    error GuardianKeyNotProven();
    error BadPqcSignature();
    error TransferFailed();
    error OverPerWithdrawalCap();
    error OverDailyCap();
    error VaultLocked();
    error NotGuardian();

    constructor(address guardian_, uint256 perWithdrawalCap_, uint256 dailyCap_) payable {
        guardian = guardian_;
        perWithdrawalCap = perWithdrawalCap_;
        dailyCap = dailyCap_;
        if (msg.value > 0) emit Deposited(msg.sender, msg.value);
    }

    receive() external payable {
        emit Deposited(msg.sender, msg.value);
    }

    /// The exact bytes the guardian signs for a withdrawal. Domain-separated
    /// so a signature for another vault, chain or purpose never verifies here.
    function withdrawalMessage(address to, uint256 amount, uint256 nonce_) public view returns (bytes memory) {
        return abi.encodePacked("QoreShield:withdraw:v1", block.chainid, address(this), to, amount, nonce_);
    }

    function withdraw(address payable to, uint256 amount, bytes calldata mldsaSignature) external {
        if (locked) revert VaultLocked();
        if (amount > perWithdrawalCap) revert OverPerWithdrawalCap();
        uint256 day = block.timestamp / 1 days;
        if (withdrawnPerDay[day] + amount > dailyCap) revert OverDailyCap();

        (bool registered,, bytes memory pubkey, bool proven) = PQC_KEYS.pqcKeyStatus(guardian);
        if (!registered || pubkey.length == 0) revert GuardianKeyNotRegistered();
        if (!proven) revert GuardianKeyNotProven();

        uint256 n = nonce;
        if (!PQC_VERIFY.pqcVerify(pubkey, mldsaSignature, withdrawalMessage(to, amount, n))) revert BadPqcSignature();

        nonce = n + 1;
        withdrawnPerDay[day] += amount;
        emit Withdrawn(to, amount, n);
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function lock() external {
        if (msg.sender != guardian) revert NotGuardian();
        locked = true;
        emit Locked(msg.sender);
    }

    function unlock() external {
        if (msg.sender != guardian) revert NotGuardian();
        locked = false;
        emit Unlocked(msg.sender);
    }
}

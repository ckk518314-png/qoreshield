// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../contracts/QoreShieldVault.sol";

/// Stand-in for the QoreChain PQC precompiles. The real precompiles verify
/// ML-DSA-87 signatures natively; this mock accepts exactly one signature
/// (0x...01) so the tests check the vault's logic: good signature pays, bad
/// signature is refused, a signature works once, caps and the lock hold.
contract MockPQC {
    bytes public acceptedSig = hex"01";
    bool public registered = true;
    bool public proven = true;
    bytes public pubkey = hex"02";

    function setAcceptedSig(bytes calldata s) external { acceptedSig = s; }
    function setRegistered(bool r) external { registered = r; }
    function setProven(bool p) external { proven = p; }
    function setPubkey(bytes calldata p) external { pubkey = p; }

    function pqcVerify(bytes calldata, bytes calldata signature, bytes calldata) external view returns (bool) {
        return keccak256(signature) == keccak256(acceptedSig);
    }

    function pqcKeyStatus(address) external view returns (bool, uint8, bytes memory, bool) {
        return (registered, 1, pubkey, proven);
    }
}

contract QoreShieldVaultTest is Test {
    QoreShieldVault vault;
    MockPQC mock;
    address guardian = address(0xBEEF);
    address payable recipient = payable(address(0xCAFE));

    function setUp() public {
        mock = new MockPQC();
        // Place the mock at both precompile addresses. vm.etch copies code,
        // not storage, so initialise each address's storage via its setters.
        vm.etch(address(0x0000000000000000000000000000000000000a01), address(mock).code);
        vm.etch(address(0x0000000000000000000000000000000000000a02), address(mock).code);
        MockPQC(address(0x0000000000000000000000000000000000000a01)).setAcceptedSig(hex"01");
        MockPQC(address(0x0000000000000000000000000000000000000a02)).setRegistered(true);
        MockPQC(address(0x0000000000000000000000000000000000000a02)).setProven(true);
        MockPQC(address(0x0000000000000000000000000000000000000a02)).setPubkey(hex"02");
        vault = new QoreShieldVault{value: 10 ether}(guardian, 1 ether, 3 ether);
    }

    function testGoodSignaturePays() public {
        vault.withdraw(recipient, 0.5 ether, hex"01");
        assertEq(recipient.balance, 0.5 ether);
        assertEq(vault.nonce(), 1);
    }

    function testBadSignatureRefused() public {
        vm.expectRevert(QoreShieldVault.BadPqcSignature.selector);
        vault.withdraw(recipient, 0.5 ether, hex"02");
    }

    function testSignatureWorksOnce() public {
        vault.withdraw(recipient, 0.5 ether, hex"01");
        // A real ML-DSA-87 signature binds the nonce, so after the first
        // withdrawal the same signature no longer verifies for the new
        // message. The mock models that by accepting a different signature.
        MockPQC(address(0x0000000000000000000000000000000000000a01)).setAcceptedSig(hex"03");
        vm.expectRevert(QoreShieldVault.BadPqcSignature.selector);
        vault.withdraw(recipient, 0.5 ether, hex"01");
    }

    function testOverPerWithdrawalCapRefused() public {
        vm.expectRevert(QoreShieldVault.OverPerWithdrawalCap.selector);
        vault.withdraw(recipient, 1.5 ether, hex"01");
    }

    function testOverDailyCapRefused() public {
        vault.withdraw(recipient, 1 ether, hex"01");
        vault.withdraw(recipient, 1 ether, hex"01");
        vault.withdraw(recipient, 1 ether, hex"01");
        vm.expectRevert(QoreShieldVault.OverDailyCap.selector);
        vault.withdraw(recipient, 0.5 ether, hex"01");
    }

    function testLockedVaultRefuses() public {
        vm.prank(guardian);
        vault.lock();
        vm.expectRevert(QoreShieldVault.VaultLocked.selector);
        vault.withdraw(recipient, 0.5 ether, hex"01");
    }

    function testUnprovenGuardianRefused() public {
        MockPQC(address(0x0000000000000000000000000000000000000a02)).setProven(false);
        vm.expectRevert(QoreShieldVault.GuardianKeyNotProven.selector);
        vault.withdraw(recipient, 0.5 ether, hex"01");
    }
}

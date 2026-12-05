// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

interface IRingQuoteToken {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address receiver, uint256 amount) external returns (bool);
}

/// @notice A single BSC beneficiary for the issuer's manually launched Flap token.
/// The issuer chooses the payee once. Flap applies the tax share before delivery.
contract RingTaxCollector {
    address public constant FLAP_VAULT_PORTAL = 0x90497450f2a706f1951b5bdda52B4E5d16f34C06;
    address public constant FLAP_GUARDIAN = 0x9e27098dcD8844bcc6287a557E0b4D09C86B8a4b;
    address public immutable issuer;
    address public immutable settlementWallet;
    mapping(address => bool) public isQuoteTokenSupported;
    address public taxToken;
    address public vaultQuoteToken;
    string public xHandle;
    uint64 public xUserId;
    uint256 public bindingBlock;
    bytes32 public directLaunchHash;
    uint256 public nonce;

    struct Payee { string handle; uint256 xid; }
    struct Field { string name; string fieldType; string description; uint8 decimals; }
    struct Schema { string description; Field[] fields; bool isArray; }
    struct Policy { string target; string operator; bytes value; string description; }
    struct Approval { string tokenType; string amountFieldName; }
    struct Method {
        string name; string description; Field[] inputs; Field[] outputs; Approval[] approvals;
        bool isInputArray; bool isOutputArray; bool isWriteMethod;
    }
    struct UI { string vaultType; string description; Method[] methods; }
    struct Validation {
        uint8 version; address quote; uint16 buy; uint16 sell; uint16 share; uint16 burn;
        uint16 dividend; uint16 lp; address reward; uint256 minimum;
    }
    // kind 0 buys Base USDC. Kind 1 buys Base ETH for settlement gas.
    struct Route {
        uint256 nonce; address deposit; uint256 amount; uint256 minimumOut;
        uint64 deadline; uint8 kind;
    }

    event Bound(address indexed token, address indexed quote, string handle, uint64 xid, bytes32 launchHash);
    event Settled(uint256 indexed nonce, address indexed deposit, address indexed caller, uint256 amount, uint256 minimumOut, uint8 kind);
    event Recovered(address indexed asset, address indexed recipient, uint256 amount);

    constructor(address launcher, address destination, address[] memory quotes) {
        require(block.chainid == 56 && launcher != address(0) && destination != address(0) && launcher != destination, "Invalid BSC setup");
        issuer = launcher;
        settlementWallet = destination;
        isQuoteTokenSupported[address(0)] = true;
        for (uint256 i; i < quotes.length; ++i) isQuoteTokenSupported[quotes[i]] = true;
    }

    receive() external payable {}

    function description() public pure returns (string memory) {
        return "Ring X Money tax share. Anyone may submit a Ring-authorized bridge quote. Recovery sends only to the Ring settlement wallet.";
    }
    function factorySpecVersion() external pure returns (string memory) { return "v2.3"; }
    function vaultSpecVersion() external pure returns (string memory) { return "v3"; }
    function vaultDataSchema() external pure returns (Schema memory schema) {
        schema.description = "Set the X payee here. Set the share under Flap tax allocation.";
        schema.fields = new Field[](2);
        schema.fields[0] = Field("handle", "string", "X username, with or without @", 0);
        schema.fields[1] = Field("xid", "uint256", "Permanent numeric X account ID. Look it up at ringbsc.fun/app/collector.", 0);
    }
    function vaultUISchema() external pure returns (UI memory ui) {
        ui.vaultType = "Ring X Money";
        ui.description = description();
        ui.methods = new Method[](1);
        ui.methods[0].name = "xHandle";
        ui.methods[0].description = "Bound X payee";
        ui.methods[0].inputs = new Field[](0);
        ui.methods[0].outputs = new Field[](1);
        ui.methods[0].outputs[0] = Field("username", "string", "X username", 0);
        ui.methods[0].approvals = new Approval[](0);
    }
    function tokenCreationPolicies() external pure returns (Policy[] memory) { return new Policy[](0); }
    function onBeforeLaunch(bytes calldata data) external view returns (bool, string memory) {
        Validation memory v = abi.decode(data, (Validation));
        if (taxToken != address(0)) return (false, "Ring collector already bound");
        if (v.version != 6 || !isQuoteTokenSupported[v.quote] || v.share == 0 || v.share > 10000)
            return (false, "Use a supported V3 tax token with a positive vault allocation");
        return (true, "");
    }
    function newVault(address token, address quote, address creator, bytes calldata data) external returns (address) {
        require(msg.sender == FLAP_VAULT_PORTAL && creator == issuer, "Flap issuer required");
        uint256 first = abi.decode(data, (uint256));
        Payee memory payee;
        if (first == 32) payee = abi.decode(data, (Payee));
        else (payee.handle, payee.xid) = abi.decode(data, (string, uint256));
        _bind(token, quote, payee, bytes32(0));
        return address(this);
    }
    /// @notice Alternative for users who paste this contract into Flap's recipient-wallet field.
    /// The keeper independently checks the finalized Flap transaction before authorizing any quote.
    function bindAfterLaunch(address token, address quote, string calldata handle, uint64 xid, bytes32 launchHash, uint8 v, bytes32 r, bytes32 s) external {
        require(msg.sender == issuer && launchHash != bytes32(0) && token.code.length != 0, "Issuer and issued token required");
        bytes32 binding = keccak256(abi.encode("ring-flap-binding-v1", block.chainid, address(this), token, quote, handle, xid, launchHash));
        _verify(binding, v, r, s);
        _bind(token, quote, Payee(handle, xid), launchHash);
    }
    function _bind(address token, address quote, Payee memory payee, bytes32 hash) internal {
        require(taxToken == address(0) && token != address(0) && isQuoteTokenSupported[quote], "Invalid binding");
        require(payee.xid != 0 && payee.xid <= type(uint64).max, "Invalid X ID");
        bytes memory src = bytes(payee.handle);
        uint256 start = src.length != 0 && src[0] == bytes1("@") ? 1 : 0;
        require(src.length > start && src.length - start <= 15, "Invalid X handle");
        bytes memory normalized = new bytes(src.length - start);
        for (uint256 i = start; i < src.length; ++i) {
            uint8 c = uint8(src[i]);
            if (c >= 65 && c <= 90) c += 32;
            require((c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c == 95, "Invalid X handle");
            normalized[i - start] = bytes1(c);
        }
        taxToken = token;
        vaultQuoteToken = quote;
        xHandle = string(normalized);
        xUserId = uint64(payee.xid);
        bindingBlock = block.number;
        directLaunchHash = hash;
        emit Bound(token, quote, xHandle, xUserId, hash);
    }

    function routeHash(Route calldata r) public view returns (bytes32) {
        return keccak256(abi.encode("ring-flap-route-v1", block.chainid, address(this),
            taxToken, vaultQuoteToken, xUserId, settlementWallet, r));
    }
    function settle(Route calldata r, uint8 v, bytes32 sigR, bytes32 sigS) external {
        require(taxToken != address(0) && r.nonce == nonce && r.deadline >= block.timestamp, "Inactive or expired quote");
        require(r.deposit != address(0) && r.deposit != address(this) && r.amount != 0 && r.minimumOut != 0 && r.kind <= 1, "Invalid quote");
        if (r.kind == 0) require(r.minimumOut >= 10_000_000, "Below 10 USDC");
        _verify(routeHash(r), v, sigR, sigS);
        ++nonce;
        _pay(vaultQuoteToken, r.deposit, r.amount);
        emit Settled(r.nonce, r.deposit, msg.sender, r.amount, r.minimumOut, r.kind);
    }
    function _verify(bytes32 message, uint8 v, bytes32 r, bytes32 s) internal view {
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", message));
        require((v == 27 || v == 28) && uint256(s) <= 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0
            && ecrecover(digest, v, r, s) == settlementWallet, "Invalid settlement signature");
    }
    /// @notice Both emergency roles can move funds only into the same Ring settlement wallet.
    function recoverToSettlement(address asset) external {
        require(msg.sender == issuer || msg.sender == FLAP_GUARDIAN, "Recovery role required");
        uint256 amount = asset == address(0) ? address(this).balance : IRingQuoteToken(asset).balanceOf(address(this));
        require(amount != 0, "No balance");
        _pay(asset, settlementWallet, amount);
        emit Recovered(asset, settlementWallet, amount);
    }
    function _pay(address asset, address to, uint256 amount) internal {
        if (asset == address(0)) {
            (bool sent,) = payable(to).call{value: amount}("");
            require(sent, "BNB transfer failed");
        } else {
            require(asset.code.length != 0, "Missing quote token");
            (bool ok, bytes memory result) = asset.call(abi.encodeCall(IRingQuoteToken.transfer, (to, amount)));
            require(ok && (result.length == 0 || abi.decode(result, (bool))), "Quote transfer failed");
        }
    }
}

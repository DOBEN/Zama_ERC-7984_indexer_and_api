// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, externalEuint64, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ERC7984} from "./token/ERC7984/ERC7984.sol";

/**
 * @title ConfidentialToken
 * @dev ERC-7984 confidential token with owner-controlled mint and burn.
 *
 * Balances and transfer amounts are encrypted on-chain via fhEVM.
 * The owner can mint to any address or burn from any address using plaintext
 * amounts (converted to encrypted form internally). Transfers between holders
 * use the standard `confidentialTransfer` functions inherited from ERC7984.
 */
contract ConfidentialToken is ERC7984, Ownable {
    event ContractURIUpdated(string newURI);

    string private _contractURIStorage;

    constructor(
        string memory name_,
        string memory symbol_,
        string memory contractURI_,
        address initialOwner_
    )
        ERC7984(name_, symbol_, contractURI_)
        Ownable(initialOwner_)
    {
        _contractURIStorage = contractURI_;
    }

    /// @inheritdoc ERC7984
    function contractURI() public view override returns (string memory) {
        return _contractURIStorage;
    }

    function setContractURI(string calldata newURI) external onlyOwner {
        _contractURIStorage = newURI;
        emit ContractURIUpdated(newURI);
    }

    /// @notice Mint `amount` tokens to `to`. Only callable by the owner.
    function mint(address to, uint64 amount) external onlyOwner {
        _mint(to, FHE.asEuint64(amount));
    }

    /// @notice Burn `amount` tokens from `from`. Only callable by the owner.
    function burn(address from, uint64 amount) external onlyOwner {
        _burn(from, FHE.asEuint64(amount));
    }
}

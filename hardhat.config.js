require("@nomicfoundation/hardhat-toolbox");

// QDay Aevum Testnet — verified live (eth_chainId 0xabe5 = 44005)
const AEVUM_RPC = process.env.AEVUM_RPC || "https://rpc-test.qday.info";
const KEY = process.env.AEVUM_PRIVATE_KEY;

module.exports = {
  solidity: "0.8.28",
  networks: {
    hardhat: { chainId: 44005, hardfork: "shanghai" },
    aevum: {
      url: AEVUM_RPC,
      chainId: 44005,
      accounts: KEY ? [KEY] : [],
    },
  },
};

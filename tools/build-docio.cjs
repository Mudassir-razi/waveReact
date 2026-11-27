const path = require("node:path");
const webpack = require("webpack");

process.env.BABEL_ENV = "production";

const root = path.resolve(__dirname, "..");
const output = process.argv[2];
if (!output) {
  console.error("Usage: npm run build:docio -- <output directory>");
  process.exit(1);
}

webpack({
  mode: "production",
  context: root,
  entry: "./src/core/renderWaveFence.js",
  output: {
    path: path.resolve(root, output),
    filename: "wavereact.js",
    globalObject: "globalThis",
    library: { name: "WaveReact", type: "global" },
  },
  module: {
    rules: [{
      test: /\.js$/,
      include: path.join(root, "src"),
      loader: "babel-loader",
      options: {
        presets: [["babel-preset-react-app", { runtime: "automatic" }]],
      },
    }],
  },
}, (error, stats) => {
  if (error) {
    console.error(error);
    process.exitCode = 1;
    return;
  }
  console.log(stats.toString({ preset: "errors-warnings", assets: true }));
  if (stats.hasErrors()) process.exitCode = 1;
});

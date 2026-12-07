/**
 * Based heavily on https://github.com/facebook/create-react-app/blob/
 *  9802941ff049a28da2682801bc182a29761b71f4/packages/react-scripts/config/webpack.config.js
 * Original Copyright (c) 2015-present, Facebook, Inc. @facebook (MIT license)
 */
const { basename } = require('path');
const { join } = require('path/posix');
const { createHash } = require('crypto');

const paths = require('../config/paths');
const modules = require('./modules');

const { ProvidePlugin, IgnorePlugin, DefinePlugin } = require('webpack');
const TerserPlugin = require('terser-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const CssMinimizerPlugin = require('css-minimizer-webpack-plugin');
const CaseSensitivePathsPlugin = require('case-sensitive-paths-webpack-plugin');
const { WebpackManifestPlugin } = require('webpack-manifest-plugin');

// @babel/runtime files the compiled sources import (allowed by ModuleScopePlugin although outside src/)
const babelRuntimeEntry = require.resolve('@babel/runtime/package.json');
const babelRuntimeEntryHelpers = require.resolve('@babel/runtime/helpers/esm/assertThisInitialized');
const babelRuntimeRegenerator = require.resolve('@babel/runtime/regenerator');

const { ModuleScopePlugin, getCSSModuleLocalIdent, getCacheIdentifier } = require('../utils/devUtils');
const reactRefreshRuntimeEntry = require.resolve('react-refresh/runtime');
const ReactRefreshWebpackPlugin = require('@pmmmwh/react-refresh-webpack-plugin');
const reactRefreshWebpackPluginRuntimeEntry =
  require.resolve('@pmmmwh/react-refresh-webpack-plugin');
const StatsWriterPlugin = require('../plugins/webpackStatsPlugin');
const RuntimeModder = require('../plugins/runtimeModder');
const RuntimeRequirementModder = require('../plugins/runtimeRequirementModder');
const PublicPathPlugin = require('../plugins/publicPathPlugin');
const WorkerGlobalThisPlugin = require('../plugins/workerGlobalThisPlugin');
const packinfo = require(paths.appPackageJson);

const cssRegex = /\.css$/;
const cssModuleRegex = /\.module\.css$/;
const sassRegex = /\.(scss|sass)$/;
const sassModuleRegex = /\.module\.(scss|sass)$/;
const jsRegex = /\.js$/;
const nodesRegex = /nodes\/.+/;

const shouldUseSourceMap = process.env.GENERATE_SOURCEMAP === 'true';
const imageInlineSizeLimit = parseInt(
  process.env.IMAGE_INLINE_SIZE_LIMIT || '10000',
);

module.exports = webpackEnv => {
  //   const paths = { appSrc: dirname, publicUrlOrPath: '/' };
  const isEnvDevelopment = webpackEnv === 'development';
  const isEnvProduction = webpackEnv === 'production';
  const isEnvProductionProfile =
    isEnvProduction && process.argv.includes('--profile');
  const useTailwind = false;
  const rootPath = basename(paths.appBuild);

  // common function to get style loaders
  const getStyleLoaders = (cssOptions, preProcessor) => {
    const loaders = [
      isEnvDevelopment && require.resolve('style-loader'),
      isEnvProduction && {
        loader: MiniCssExtractPlugin.loader,
        // css is located in `static/css`, use '../../' to locate index.html folder
        // in production `paths.publicUrlOrPath` can be a relative path
        options: {},
      },
      {
        loader: require.resolve('css-loader'),
        options: cssOptions,
      },
      {
        // Options for PostCSS as we reference these options twice
        // Adds vendor prefixing based on your specified browser support in
        // package.json
        loader: require.resolve('postcss-loader'),
        options: {
          postcssOptions: {
            // Necessary for external CSS imports to work
            // https://github.com/facebook/create-react-app/issues/2677
            ident: 'postcss',
            config: false,
            plugins: !useTailwind
              ? [
                  'postcss-flexbugs-fixes',
                  [
                    'postcss-preset-env',
                    {
                      autoprefixer: {
                        flexbox: 'no-2009',
                      },
                      enableClientSidePolyfills: true,
                      stage: 3,
                    },
                  ],
                  // Adds PostCSS Normalize as the reset css with default options,
                  // so that it honors browserslist config in package.json
                  // which in turn let's users customize the target behavior as per their needs.
                  'postcss-normalize',
                  [
                    require.resolve('../plugins/cssWrapperPlugin'),
                    { selector: '.quarantine-parent' },
                  ],
                ]
              : [
                  'tailwindcss',
                  'postcss-flexbugs-fixes',
                  [
                    'postcss-preset-env',
                    {
                      autoprefixer: {
                        flexbox: 'no-2009',
                      },
                      enableClientSidePolyfills: true,
                      stage: 3,
                    },
                  ],
                  [
                    require.resolve('../plugins/cssWrapperPlugin'),
                    { selector: '.quarantine-parent' },
                  ],
                ],
          },
          sourceMap: isEnvProduction ? shouldUseSourceMap : isEnvDevelopment,
        },
      },
    ].filter(Boolean);
    if (preProcessor) {
      loaders.push(
        {
          loader: require.resolve('resolve-url-loader'),
          options: {
            sourceMap: isEnvProduction ? shouldUseSourceMap : isEnvDevelopment,
            root: paths.appSrc,
          },
        },
        {
          loader: require.resolve(preProcessor),
          options: {
            sourceMap: true,
          },
        },
      );
    }
    return loaders;
  };

  const shouldUseReactRefresh = process.env.FAST_REFRESH !== 'false';
  const baseBabelLoaderConfig = {
    loader: require.resolve('babel-loader'),
    options: {
      babelrc: false,
      configFile: false,
      compact: false,
      cacheDirectory: true,
      cacheCompression: false,
      cacheIdentifier: getCacheIdentifier(
        isEnvProduction ? 'production' : isEnvDevelopment && 'development',
        ['@babel/core', '@babel/preset-env', '@babel/runtime', 'babel-loader', '@design-express/node-scripts'],
      ),
      sourceMaps: shouldUseSourceMap,
      inputSourceMap: shouldUseSourceMap,
    },
  };
  const jsxBabelLoaderConfig = {
    loader: baseBabelLoaderConfig.loader,
    options: {
      ...baseBabelLoaderConfig.options,
      presets: [[require.resolve('./babel.config'), { useReactPreset: true }]],
    },
  };
  const nonJsxBabelLoaderConfig = {
    loader: baseBabelLoaderConfig.loader,
    options: {
      ...baseBabelLoaderConfig.options,
      presets: [[require.resolve('./babel.config'), { useReactPreset: false }]],
    },
  };
  const workerBabelConfig = {
    loader: baseBabelLoaderConfig.loader,
    options: {
      ...baseBabelLoaderConfig.options,
      presets: [
        [
          require.resolve('./babel.config'),
          { globalKey: 'globalThis', useReactPreset: false },
        ],
      ],
    },
  };
  return {
    entry: [
      isEnvDevelopment &&
        shouldUseReactRefresh &&
        require.resolve('@pmmmwh/react-refresh-webpack-plugin/client/ReactRefreshEntry.js'),
      isEnvDevelopment &&
        shouldUseReactRefresh &&
        require.resolve('react-refresh/runtime'),
      paths.appSrc,
    ].filter(Boolean),
    experiments: {
      // asyncWebAssembly: true,
      syncWebAssembly: true,
      // outputModule: true,
    },
    module: {
      strictExportPresence: true,
      exprContextCritical: false,
      parser: {
        javascript: {
          // webpack ≥5.10x also reports imports that are never used (e.g. type names left over in JS code copied
          // from TypeScript); older node-scripts builds accepted them. Report missing imports as warnings and keep
          // missing re-exports as errors.
          importExportsPresence: 'warn',
          reexportExportsPresence: 'error',
        },
      },
      rules: [
        shouldUseSourceMap && {
          enforce: 'pre',
          exclude: /@babel(?:\/|\\{1,2})runtime/,
          test: /\.(js|mjs|jsx|ts|tsx|css)$/,
          loader: require.resolve('source-map-loader'),
        },
        {
          oneOf: [
            {
              test: [/\.avif$/],
              type: 'asset',
              mimetype: 'image/avif',
              parser: {
                dataUrlCondition: {
                  maxSize: imageInlineSizeLimit,
                },
              },
            },
            {
              test: [/\.bmp$/, /\.gif$/, /\.jpe?g$/, /\.png$/],
              type: 'asset',
              parser: {
                dataUrlCondition: {
                  maxSize: imageInlineSizeLimit,
                },
              },
              // generator: {
              //   filename: 'static/media/[name].[hash].[ext]',
              // },
            },
            {
              test: /\.svg$/,
              use: [
                {
                  loader: require.resolve('@svgr/webpack'),
                  options: {
                    prettier: false,
                    svgo: false,
                    svgoConfig: {
                      plugins: [{ removeViewBox: false }],
                    },
                    titleProp: true,
                    ref: true,
                  },
                },
                {
                  loader: require.resolve('file-loader'),
                  options: {
                    name: isEnvProduction
                      ? 'assets/[hash].[ext]'
                      : '[hash].[ext]',
                  },
                },
              ],
              issuer: {
                and: [/\.(ts|tsx|js|jsx|md|mdx)$/],
              },
            },
            {
              test: /\.py$/i,
              loader: require.resolve('../loaders/pythonLoader'),
            },
            {
              test: /\.worker\.(js|mjs)$/,
              use: [
                {
                  loader: require.resolve('@liradb2000/worker-loader'),
                  options: {
                    inline: 'fallback',
                    // development: workers start from a BLOB (the bundle is served from another origin than the page:
                    // dev server, VS Code webview). INLINE_WORKER_SOURCE=false (the Fabrica VS Code extension's watch)
                    // inlines only a loader of the emitted worker file instead of the worker's whole source — the main
                    // bundle otherwise carries every worker bundle as a string (an nxv3d-plugins watch build: 155 MB).
                    forceInline: isEnvDevelopment ? (process.env.INLINE_WORKER_SOURCE === 'false' ? 'url' : true) : false,
                    filename: 'chunks/[name].[contenthash:8].wjs',
                  },
                },
                workerBabelConfig,
              ],
            },
            {
              ...jsxBabelLoaderConfig,
              test: /\.(jsx|tsx)$/,
              exclude: [
                /node_modules/,
                /@babel(?:\/|\\{1,2})runtime/,
                /\.worker\.(js|mjs)$/,
              ],
            },
            {
              ...nonJsxBabelLoaderConfig,
              test: /\.(js|mjs|cjs|ts)$/,
              exclude: [
                /node_modules/,
                /@babel(?:\/|\\{1,2})runtime/,
                /\.worker\.(js|mjs)$/,
              ],
            },
            {
              test: cssRegex,
              exclude: cssModuleRegex,
              use: getStyleLoaders({
                importLoaders: 1,
                sourceMap: isEnvProduction
                  ? shouldUseSourceMap
                  : isEnvDevelopment,
                modules: {
                  mode: 'icss',
                  namedExport: false,
                  exportLocalsConvention: 'as-is',
                },
              }),
              sideEffects: true,
            },
            {
              test: cssModuleRegex,
              use: getStyleLoaders({
                importLoaders: 1,
                sourceMap: isEnvProduction
                  ? shouldUseSourceMap
                  : isEnvDevelopment,
                modules: {
                  mode: 'local',
                  getLocalIdent: getCSSModuleLocalIdent,
                  namedExport: false,
                  exportLocalsConvention: 'as-is',
                },
              }),
            },
            {
              test: sassRegex,
              exclude: sassModuleRegex,
              use: getStyleLoaders(
                {
                  importLoaders: 3,
                  sourceMap: isEnvProduction
                    ? shouldUseSourceMap
                    : isEnvDevelopment,
                  modules: {
                    mode: 'icss',
                    namedExport: false,
                    exportLocalsConvention: 'as-is',
                  },
                },
                'sass-loader',
              ),
              sideEffects: true,
            },
            {
              test: sassModuleRegex,
              use: getStyleLoaders(
                {
                  importLoaders: 3,
                  sourceMap: isEnvProduction
                    ? shouldUseSourceMap
                    : isEnvDevelopment,
                  modules: {
                    mode: 'local',
                    getLocalIdent: getCSSModuleLocalIdent,
                    namedExport: false,
                    exportLocalsConvention: 'as-is',
                  },
                },
                'sass-loader',
              ),
            },
            // "file" loader makes sure those assets get served by WebpackDevServer.
            // When you `import` an asset, you get its (virtual) filename.
            // In production, they would get copied to the `build` folder.
            // This loader doesn't use a "test" so it will catch all modules
            // that fall through the other loaders.
            {
              test: [/\.json$/, /\.wasm$/],
              resourceQuery: /url/,
              type: 'asset/resource',
            },
            {
              // Exclude `js` files to keep "css" loader working as it injects
              // its runtime that would otherwise be processed through "file" loader.
              // Also exclude `html` and `json` extensions so they get processed
              // by webpacks internal loaders.
              exclude: [
                /^$/,
                /\.(js|mjs|cjs|jsx|ts|tsx)$/,
                /\.html$/,
                /\.json$/,
                /\.wasm$/,
              ],
              type: 'asset/resource',
              dependency: { not: ['url'] },
              // generator: {
              //   filename: 'static/media/[name].[hash].[ext]',
              // },
            },
            // ** STOP ** Are you adding a new loader?
            // Make sure to add the new loader(s) before the "file" loader.

          ],
        },
      ].filter(Boolean),
    },
    plugins: [
      isEnvProduction && new RuntimeRequirementModder(),
      new ProvidePlugin({
        process: 'process/browser',
        Buffer: ['buffer', 'Buffer'],
      }),
      // worker code (emitted *.wjs and development's inlined workers): window → globalThis
      new WorkerGlobalThisPlugin(),
      // Experimental hot reloading for React .
      // https://github.com/facebook/react/tree/main/packages/react-refresh
      isEnvDevelopment &&
        shouldUseReactRefresh &&
        new ReactRefreshWebpackPlugin({
          overlay: false,
          library: packinfo.name.replace('@', ''),
        }),
      isEnvDevelopment &&
        shouldUseReactRefresh &&
        new DefinePlugin({
          'process.env.NXV_NODE_NAME': `"${packinfo.name}"`,
        }),
      // Watcher doesn't work well if you mistype casing in a path so we use
      // a plugin that prints an error when you attempt to do this.
      // See https://github.com/facebook/create-react-app/issues/240
      isEnvDevelopment && new CaseSensitivePathsPlugin(),
      isEnvProduction && new RuntimeModder(),
      isEnvProduction &&
        new MiniCssExtractPlugin({
          runtime: false,
          experimentalUseImportModule: false,
          filename: 'css/[contenthash].css',
          chunkFilename: 'css/[contenthash].chunk.css',
        }),
      // Generate an asset manifest file with the following content:
      // - "files" key: Mapping of all asset filenames to their corresponding
      //   output file so that tools can pick it up without having to parse
      //   `index.html`
      // - "entrypoints" key: Array of files which are included in `index.html`,
      //   can be used to reconstruct the HTML if necessary
      new WebpackManifestPlugin({
        fileName: 'manifest.json',
        publicPath: paths.publicUrlOrPath,
        removeKeyHash: false,
        generate: (seed, files, entrypoints) => {
          const manifestFiles = files.reduce((manifest, file) => {
            manifest[file.name] = join(file.path);
            return manifest;
          }, seed);

          const fileMapper = files.reduce((manifest, file) => {
            if (file.chunk?.ids)
              for (let id of file.chunk.ids) {
                manifest.push([Number(id), manifestFiles[file.name]]);
              }
            return manifest;
          }, []);

          const _cachedFileMapper = Object.fromEntries(
            fileMapper.map(([k, v]) => [v, k]),
          );

          const _runtimePath = manifestFiles['runtime.js'];

          return {
            xnodeVersion: '1.0.0',
            name: packinfo.name.replace('@', ''),
            version: packinfo.version,
            license: packinfo.license,
            summary: packinfo.summary,
            description: packinfo.description,
            keywords: packinfo.keywords,
            sandbox: packinfo.sandbox,
            readme: packinfo.readme,
            rootPath,
            files: manifestFiles,
            fileMap: Object.fromEntries(
              fileMapper.filter(([, _path]) => jsRegex.test(_path)),
            ),
            entrypoints: Object.entries(entrypoints)
              .map(([nodesName, chunks]) => {
                if (nodesName.startsWith('nodes/')) {
                  const filePath = manifestFiles[`${nodesName}.js`];
                  return [
                    nodesName,
                    ...chunks
                      .filter(n => {
                        let _n = `${rootPath}/${n}`;
                        return _n !== _runtimePath && _n !== filePath;
                      })
                      .reduce(
                        (c, n) => {
                          if (jsRegex.test(n))
                            c[0].push(_cachedFileMapper[manifestFiles[n]]);
                          else
                            c[1].push(manifestFiles[n] ?? `${rootPath}/${n}`);
                          return c;
                        },
                        [[], []],
                      ),
                    _cachedFileMapper[filePath],
                  ];
                }
                return false;
              })
              .filter(Boolean),
          };
        },
      }),
      new StatsWriterPlugin({
        stats: ['chunks', 'entrypoints', 'children'],
        transform(data, { compiler: compilation } = {}) {
          try {
            // The names files are emitted under. A worker a child compilation (worker-loader) emitted can be renamed
            // afterwards in this compilation: PublicPathPlugin rewrites the public path in it (workers that load a
            // .wasm / asset do), RealContentHashPlugin then gives it a new [contenthash] and updates the code that
            // loads it — the child compilation's stats keep the old name, which is in no build. Such a name is
            // mapped to the emitted file that differs only in its hash.
            const emitted = new Set((compilation?.getAssets?.() ?? []).map(a => a.name));
            const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const finalName = file => {
              if (!emitted.size || emitted.has(file)) return file;
              const pattern = new RegExp(`^${file.split(/[0-9a-f]{8,}/).map(escapeRe).join('[0-9a-f]{8,}')}$`);
              const hits = [...emitted].filter(n => pattern.test(n));
              return hits.length === 1 ? hits[0] : file;
            };
            const emittedNames = c => ({
              ...c,
              files: (c.files ?? []).map(finalName),
              auxiliaryFiles: (c.auxiliaryFiles ?? []).map(finalName),
            });
            // Chunk ids are unique only within one compilation: chunks of child compilations (worker-loader) get a
            // scope of their own. mini-css-extract-plugin's child compilations (one per CSS module, entry "child",
            // so every one has the same deterministic chunk id) only evaluate the CSS — the main compilation emits
            // it — and are left out.
            const chunks = data.chunks.map(c => ({ ...emittedNames(c), scope: '' }));
            (data.children ?? [])
              .filter(child => !/^mini-css-extract-plugin\b/.test(child.name ?? ''))
              .forEach((child, i) =>
                chunks.push(
                  ...(child.chunks ?? []).map(c => ({
                    ...emittedNames(c),
                    scope: `${child.name ?? 'child'}#${i}|`,
                  })),
                ),
              );

            const entrypoints = chunks.filter(
              ({ initial, runtime, files }) =>
                initial &&
                !(runtime[0] == 'runtime' && files[0] === 'runtime.js'),
            );

            const refinedChunks = chunks.reduce(
              (
                collector,
                {
                  initial,
                  entry,
                  names,
                  files,
                  auxiliaryFiles,
                  id,
                  parents,
                  runtime,
                  children,
                  scope,
                },
              ) => {
                for (let _runtime of runtime) {
                  const key = `${scope}${_runtime}::${id}`;
                  const merged = collector.get(key);
                  if (merged) {
                    // the same chunk listed twice in one compilation: keep the union
                    merged.initial = merged.initial || initial;
                    merged.entry = merged.entry || entry;
                    merged.names = [...new Set([...merged.names, ...names])];
                    merged.files = [...new Set([...merged.files, ...files])];
                    merged.auxiliaryFiles = [
                      ...new Set([...merged.auxiliaryFiles, ...auxiliaryFiles]),
                    ];
                    merged.parents = [
                      ...new Set([...merged.parents, ...parents]),
                    ];
                    merged.runtime = [
                      ...new Set([...merged.runtime, ...runtime]),
                    ];
                    merged.children = [
                      ...new Set([...merged.children, ...children]),
                    ];
                    continue;
                  }
                  collector.set(key, {
                    initial,
                    entry,
                    names,
                    files,
                    auxiliaryFiles,
                    id,
                    parents,
                    runtime,
                    children,
                    scope,
                  });
                }
                return collector;
              },
              new Map(),
            );

            const _cachedDepencyInfo = new Map();
            const _circularDependency = new Map();

            function injectDependecyInfo(id, ancestor) {
              if (_cachedDepencyInfo.has(id)) return _cachedDepencyInfo.get(id);

              const {
                files = [],
                auxiliaryFiles = [],
                children = [],
                runtime = [],
                scope = '',
              } = refinedChunks.get(id) ?? {};

              const _dependencies = [...files];
              const _assets = [...auxiliaryFiles];

              if (children?.length > 0) {
                for (let _runtime of runtime) {
                  for (let childID of children) {
                    const childKey = `${scope}${_runtime}::${childID}`;
                    if (ancestor.has(childKey)) {
                      const ancestorArr = [...ancestor];
                      _circularDependency.set(
                        childKey,
                        ancestorArr.slice(ancestorArr.indexOf(childKey)),
                      );
                      continue;
                    } else {
                      const { chunks, assets } = injectDependecyInfo(
                        childKey,
                        new Set([...ancestor, childKey]),
                      );
                      _dependencies.push(...chunks);
                      _assets.push(...assets);
                    }
                  }
                }
              }

              const _deduplicatedInfo = {
                chunks: new Set(_dependencies),
                assets: new Set(_assets),
              };

              if (_circularDependency.has(id)) {
                const depIDs = _circularDependency.get(id);
                depIDs.forEach(_id =>
                  _cachedDepencyInfo.set(_id, _deduplicatedInfo),
                );
                _circularDependency.delete(id);
              }

              _cachedDepencyInfo.set(id, _deduplicatedInfo);
              return _deduplicatedInfo;
            }

            return JSON.stringify(
              entrypoints.reduce((collector, { names, runtime, id, scope }) => {
                const _chunks = [];
                const _assets = [];
                for (let _runtime of runtime) {
                  const { chunks, assets } = injectDependecyInfo(
                    `${scope}${_runtime}::${id}`,
                    new Set([`${scope}${_runtime}::${id}`]),
                  );
                  _chunks.push(...chunks);
                  _assets.push(...assets);
                }

                collector[names[0]] = {
                  chunks: [...new Set(_chunks)].map(p => join(rootPath, p)),
                  assets: [...new Set(_assets)].map(p => join(rootPath, p)),
                };
                return collector;
              }, {}),
            );
          } catch (e) {
            console.error(e);
          }
        },
      }),
      // Moment.js is an extremely popular library that bundles large locale files
      // by default due to how webpack interprets its code. This is a practical
      // solution that requires the user to opt into importing specific locales.
      // https://github.com/jmblog/how-to-optimize-momentjs-with-webpack
      // You can remove this if you don't use Moment.js:
      new IgnorePlugin({
        resourceRegExp: /^\.\/locale$/,
        contextRegExp: /moment$/,
      }),
      isEnvProduction &&
        new PublicPathPlugin({
          base: join('/pkg/file', createHash('sha256').update(packinfo.name.replace('@', '')).digest('hex'), 'build/'),
        }),
    ].filter(Boolean),
    resolve: {
      // This allows you to set a fallback for where webpack should look for modules.
      // We placed these paths second because we want `node_modules` to "win"
      // if there are any conflicts. This matches Node resolution mechanism.
      // https://github.com/facebook/create-react-app/issues/253
      modules: ['node_modules', paths.appNodeModules].concat(
        modules.additionalModulePaths || [],
      ),
      extensions: ['.ts', '.tsx', '.js', '.jsx'],
      // alias: {
      //     "#extension:": path.resolve(dirname, "./node_modules/"),
      //     URLs: path.resolve(__dirname, "./Urls/index.js"),
      //     TYPEs: path.resolve(__dirname, "./type.js"),
      // },
      fallback: {
        fs: false,
        'node-fetch': false,
        stream: require.resolve('stream-browserify'),
        buffer: require.resolve('buffer/'),
        vm: require.resolve('vm-browserify'),
        url: require.resolve('url/'),
        constants: require.resolve('constants-browserify'),
        util: require.resolve('util/'),
        'process/browser': require.resolve('process/browser'),
      },
      plugins: [
        // Prevents users from importing files from outside of src/ (or node_modules/).
        // This often causes confusion because we only process files within src/ with babel.
        // To fix this, we prevent you from importing files out of src/ -- if you'd like to,
        // please link the files into your node_modules/ and let module-resolution kick in.
        // Make sure your source files are compiled, as they will not be processed in any way.
        new ModuleScopePlugin(paths.appSrc, [
          paths.appPackageJson,
          reactRefreshRuntimeEntry,
          reactRefreshWebpackPluginRuntimeEntry,
          babelRuntimeEntry,
          babelRuntimeEntryHelpers,
          babelRuntimeRegenerator,
        ]),
      ],
    },
    output: {
      iife: !isEnvProduction,
      // path: path.resolve(dirname, "dist"),
      path: paths.appBuild,
      filename: isEnvProduction
        ? pathData => {
            return nodesRegex.test(pathData.chunk.name)
              ? 'nodes/[contenthash].js'
              : pathData.chunk.name === 'runtime'
                ? '[name].js'
                : '[name].[contenthash:8].js';
          }
        : '[name].js',
      //   publicPath: `/installedext/${'Test'}/dist/`,
      // library: "react-component-library",
      // libraryTarget: 'global',
      // chunkLoading: 'import',
      chunkLoading: isEnvDevelopment ? 'jsonp' : 'import',
      chunkLoadingGlobal: `webpackChunk${packinfo.name.replace(
        /^@([^/]+)\/(.+)$/,
        '$1_$2',
      )}`,
      globalObject: isEnvDevelopment ? 'globalThis' : 'dxnexivil',
      importFunctionName: 'fetcher',
      // chunkFormat: 'module',
      chunkFormat: 'array-push',
      // chunkFormat: 'commonjs',
      chunkFilename: isEnvProduction
        ? 'chunks/[contenthash].js'
        : isEnvDevelopment && '[name].[contenthash:8].chunk.js',
      // // Bug: https://github.com/callstack/repack/issues/201#issuecomment-1186682200
      // clean: true,
      libraryTarget: isEnvDevelopment ? 'window' : 'amd',
      library: {
        umdNamedDefine: true,
        type: isEnvDevelopment ? 'window' : 'amd',
      },
      uniqueName: packinfo.name.replace('@', ''),
      assetModuleFilename: isEnvProduction
        ? 'assets/[contenthash][ext]'
        : '[name].[contenthash:8][ext]',
    },
    externals: [
      {
        react: 'react',
        React: 'react',
        'react-dom': 'react-dom',
        'react/jsx-runtime': 'react/jsx-runtime',
        'react/jsx-dev-runtime': 'react/jsx-dev-runtime',
        path: 'path',
        crypto: 'crypto',
        'react-i18next': 'react-i18next',
        '@mui/material': '@mui/material',
        '@mui/material/utils': '@mui/material/utils',
        '@mui/lab': '@mui/lab',
        three: 'three',
        immutable: 'immutable',
        lodash: 'lodash',
        'litegraph.js': 'LiteGraph',
        'react-virtualized': 'react-virtualized',
        'zstd-codec': 'zstd-codec',
        zustand: 'zustand',
        // "@design-express/components/widget": "@design-express/components/widget",
        // "@design-express/components/virtualized": "@design-express/components/virtualized",
        // "@design-express/components/markdown": "@design-express/components/markdown",
        // "@design-express/utils/auth": "@design-express/utils/auth",
        // "@design-express/utils/axios": "@design-express/utils/axios",
        // "@design-express/utils/converter": "@design-express/utils/converter",
        // "@design-express/utils/labs": "@design-express/utils/labs",
        // "@design-express/utils/cookies": "@design-express/utils/cookies",
        // "@design-express/utils/settings": "@design-express/utils/settings",
        'system/ui': 'system/ui',
      },
      /@design-express\//,
      /#extension:/i,
    ],
    optimization: {
      moduleIds: isEnvDevelopment ? 'named' : 'deterministic',
      runtimeChunk: isEnvDevelopment
        ? 'single'
        : {
            name: 'runtime',
          },
      removeAvailableModules: true,
      usedExports: true,
      innerGraph: true,
      sideEffects: false,
      splitChunks: isEnvProduction && {
        chunks: 'async',
        usedExports: true,
        // name: isEnvProduction
        // ? 'static/js/[name].[contenthash:8].chunk.js'
        // : isEnvDevelopment && 'static/js/[name].chunk.js',
        cacheGroups: {
          shared: {
            test: /[\\/]shared[\\/]/,
            // filename: 'js/[name]/bundle.js',
            filename: isEnvProduction
              ? 'chunks/[contenthash].js'
              : '[contenthash].js',
            chunks: 'all',
            // enforce: true,
            reuseExistingChunk: true,
          },
          vendor: {
            idHint: 'vendors',
            test: /[\\/]node_modules[\\/]/,
            // filename: 'js/[name]/bundle.js',
            filename: isEnvProduction
              ? 'chunks/[contenthash].js'
              : '[contenthash].js',
            chunks: 'all',
            // enforce: true,
            reuseExistingChunk: true,
          },
        },
        // chunks: 'async',
        // // minSize: 20000,
        // // minRemainingSize: 0,
        // // minChunks: 1,
        // // maxAsyncRequests: 30,
        // // maxInitialRequests: 30,
        // // enforceSizeThreshold: 50000,
        // cacheGroups: {
        //   defaultVendors: {
        //     enforce: true,
        //     test: /[\\/]node_modules[\\/]/,
        //     priority: -10,
        //     reuseExistingChunk: true,
        //   },
        //   default: {
        //     minChunks: 2,
        //     priority: -20,
        //     reuseExistingChunk: true,
        //   },
        // },
      },
      minimize: isEnvProduction,
      minimizer: [
        // This is only used in production mode
        new TerserPlugin({
          parallel: true,
          // minify: TerserPlugin.swcMinify,
          // minify: TerserPlugin.esbuildMinify,
          terserOptions: {
            module: true,
            toplevel: true,
            parse: {
              // We want terser to parse ecma 8 code. However, we don't want it
              // to apply any minification steps that turns valid ecma 5 code
              // into invalid ecma 5 code. This is why the 'compress' and 'output'
              // sections only apply transformations that are ecma 5 safe
              // https://github.com/facebook/create-react-app/pull/4234
              ecma: 8,
            },
            compress: {
              ecma: 5,
              warnings: false,
              // Disabled because of an issue with Uglify breaking seemingly valid code:
              // https://github.com/facebook/create-react-app/issues/2376
              // Pending further investigation:
              // https://github.com/mishoo/UglifyJS2/issues/2011
              comparisons: false,
              // Disabled because of an issue with Terser breaking valid code:
              // https://github.com/facebook/create-react-app/issues/5250
              // Pending further investigation:
              // https://github.com/terser-js/terser/issues/120
              inline: 2,
              pure_getters: true,
              // defaults: false,
              toplevel: true,
              negate_iife: false,
            },
            mangle: {
              safari10: true,
            },
            // Added for profiling in devtools
            keep_classnames: isEnvProductionProfile,
            keep_fnames: isEnvProductionProfile,
            output: {
              ecma: 5,
              comments: false,
              // Turned on because emoji and regex is not minified properly using default
              // https://github.com/facebook/create-react-app/issues/2488
              ascii_only: true,
            },
          },
        }),
        // This is only used in production mode
        new CssMinimizerPlugin(),
      ],
    },
    mode: isEnvProduction ? 'production' : 'development',
    // Persistent cache: fast rebuilds after the first build (watch, start, repeated builds).
    // NODE_SCRIPTS_CACHE=false disables it, NODE_SCRIPTS_CACHE_DIR moves it (default node_modules/.cache/node-scripts).
    // One folder per Node ABI: packs are V8-serialized, and VS Code (Electron) and the terminal Node can't read each other's.
    cache:
      process.env.NODE_SCRIPTS_CACHE === 'false'
        ? false
        : {
            type: 'filesystem',
            name: webpackEnv,
            cacheDirectory: require('path').join(
              process.env.NODE_SCRIPTS_CACHE_DIR || require('path').join(paths.appNodeModules, '.cache', 'node-scripts'),
              `node-${process.versions.modules}`,
            ),
            buildDependencies: {
              config: [
                __filename,
                require.resolve('./babel.config'),
                paths.appPackageJson,
                ...[paths.appWiredWebpack + '.js'].filter(f => require('fs').existsSync(f)),
              ],
            },
          },
    devtool: isEnvProduction ? (shouldUseSourceMap ? 'source-map' : false) : 'eval',
    stats: {
      children: true,
    },
  };
};

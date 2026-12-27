set -e
export JAVA_HOME=/opt/homebrew/opt/openjdk@17 PATH=/opt/homebrew/opt/openjdk@17/bin:$PATH
cd /private/tmp/claude-501/s/298063665826/scratchpad/ios/bridge; rm -rf cls; mkdir cls; javac --release 17 -proc:none -cp /Users/nis/Documents/GitHub/MTGClownfish/bridge/target/forge-bridge-0.1.0.jar -d cls $(find src/main/java -name '*.java'); [ ! -d src/main/resources ] || cp -R src/main/resources/. cls/; jar cf bridge.jar -C cls .
export HOME=/private/tmp/claude-501/s/298063665826/scratchpad/ios/home JAVA_TOOL_OPTIONS="-Duser.home=/private/tmp/claude-501/s/298063665826/scratchpad/ios/home" APP_ID=test.engine APP_EXEC=EngineTest
cd /private/tmp/claude-501/s/298063665826/scratchpad/ios; mvn -q install:install-file -Dfile=/private/tmp/claude-501/s/298063665826/scratchpad/ios/bridge/bridge.jar -DpomFile=/Users/nis/Documents/GitHub/MTGClownfish/bridge/pom.xml
cp -R /private/tmp/claude-501/s/298063665826/scratchpad/ios/test/tabletop /private/tmp/claude-501/s/298063665826/scratchpad/ios/forge/forge-gui-ios/src/
cd /private/tmp/claude-501/s/298063665826/scratchpad/ios/forge/forge-gui-ios; bash pipeline/run.sh
unset JAVA_TOOL_OPTIONS; bash /private/tmp/claude-501/s/298063665826/scratchpad/ios/rvmcfg/compile.sh

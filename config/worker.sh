#!/bin/sh
# Every three hours: read the weather, then make the forecast again from the latest records.
# If one of them fails, the last saved result stays, with its age.
trap 'exit 0' TERM INT
while true; do
    if [ "$TENGU_WEATHER" != "off" ]; then
        python -m pipeline.weather || echo "Weather not updated"
    fi
    python -m pipeline.forecast || echo "Forecast not updated"
    sleep 10800 &
    wait $!
done

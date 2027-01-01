#!/bin/sh
# Every three hours: read the weather, then make the forecast again from the latest records.
# If one of them fails, the last saved result stays, with its age.
# With TENGU_RELOAD_DAYS, the invented sample is made again after that many days, so its dates stay current.
trap 'exit 0' TERM INT
runs=0
while true; do
    if [ "${TENGU_RELOAD_DAYS:-0}" -gt 0 ] && [ "$runs" -ge $((TENGU_RELOAD_DAYS * 8)) ]; then
        python -m pipeline.load && runs=0 || echo "Sample not updated"
    fi
    case "${TENGU_WEATHER:-on}" in
        off) ;;
        simulated) python -m pipeline.simulated_weather || echo "Weather not updated" ;;
        *) python -m pipeline.weather || echo "Weather not updated" ;;
    esac
    python -m pipeline.forecast || echo "Forecast not updated"
    runs=$((runs + 1))
    sleep 10800 &
    wait $!
done
